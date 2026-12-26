-- OneSpace: 15-minute invitation links with owner approval.
-- Existing workspaces, files, profiles and memberships are preserved.
create extension if not exists pgcrypto;
create table if not exists public.onespace_invite_links (
 id uuid primary key default gen_random_uuid(),
 vault_id uuid not null references public.vaults(id) on delete cascade,
 token_hash text not null unique,
 expires_at timestamptz not null,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
create table if not exists public.onespace_access_requests (
 id uuid primary key default gen_random_uuid(),
 vault_id uuid not null references public.vaults(id) on delete cascade,
 requester_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','approved','declined','expired')),
 created_at timestamptz not null default now(),
 decided_at timestamptz,
 decided_by uuid references auth.users(id),
 unique(vault_id,requester_id)
);
alter table public.onespace_invite_links enable row level security;
alter table public.onespace_access_requests enable row level security;
revoke all on public.onespace_invite_links from anon,authenticated;
revoke all on public.onespace_access_requests from anon,authenticated;

alter table public.onespace_invite_links add column if not exists share_id text;
alter table public.onespace_invite_links add column if not exists access_code text;
drop function if exists public.create_onespace_approval_invite(uuid);
create function public.create_onespace_approval_invite(p_vault_id uuid)
returns table(invite_token text,share_id text,access_code text,expires_at timestamptz)
language plpgsql security definer set search_path=public,extensions as $$
declare raw_token text; expiry timestamptz; sid text; code text;
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 if not exists(select 1 from public.vaults where id=p_vault_id and owner_id=auth.uid()) then raise exception 'Only the workspace owner can create an invitation'; end if;
 select p.share_id into sid from public.vault_profiles p join public.vaults v on v.owner_id=p.user_id where v.id=p_vault_id;
 select c.access_code into code from public.vault_access_codes c where c.vault_id=p_vault_id;
 if sid is null or code is null then raise exception 'Shared ID or current invitation code is not available'; end if;
 raw_token:=encode(gen_random_bytes(32),'hex'); expiry:=now()+interval '15 minutes';
 insert into public.onespace_invite_links(vault_id,token_hash,expires_at,created_by,share_id,access_code) values(p_vault_id,encode(digest(raw_token,'sha256'),'hex'),expiry,auth.uid(),sid,code);
 return query select raw_token,sid,code,expiry;
end; $$;

drop function if exists public.request_onespace_workspace_access(text);
create or replace function public.request_onespace_workspace_access(p_token text,p_share_id text,p_code text)
returns table(request_id uuid,workspace_name text,owner_name text,expires_at timestamptz)
language plpgsql security definer set search_path=public,extensions as $$
declare l public.onespace_invite_links%rowtype; owner_display text; rid uuid;
begin
 if auth.uid() is null then raise exception 'Sign in to your OneSpace account first'; end if;
 if coalesce(auth.jwt()->>'is_anonymous','false')='true' then raise exception 'Create your own OneSpace account or sign in before requesting access'; end if;
 select * into l from public.onespace_invite_links where token_hash=encode(digest(coalesce(p_token,''),'sha256'),'hex') order by created_at desc limit 1;
 if l.id is null or l.expires_at<=now() then raise exception 'This invitation or its 15-minute code validity has expired. Ask the owner for a new link.'; end if;
 if upper(trim(coalesce(p_share_id,'')))<>upper(l.share_id) or trim(coalesce(p_code,''))<>l.access_code then raise exception 'The Shared ID or invitation code does not match this link.'; end if;
 if not exists(select 1 from public.vaults v join public.vault_profiles p on p.user_id=v.owner_id where v.id=l.vault_id and p.share_id=l.share_id) then raise exception 'This invitation is no longer valid.'; end if;
 if exists(select 1 from public.vault_members where vault_id=l.vault_id and user_id=auth.uid()) then raise exception 'You already have access to this workspace'; end if;
 select r.id into rid
 from public.onespace_access_requests as r
 where r.vault_id=l.vault_id
   and r.requester_id=auth.uid()
   and r.status='pending';

 if rid is null then
  insert into public.onespace_access_requests(vault_id,requester_id,status)
  values(l.vault_id,auth.uid(),'pending')
  on conflict(vault_id,requester_id) do update
    set status='pending',
        created_at=now(),
        decided_at=null,
        decided_by=null
    where public.onespace_access_requests.status in ('declined','expired','approved')
  returning id into rid;
 end if;

 if rid is null then
  raise exception 'An access request is already pending for this workspace';
 end if;
 select display_name into owner_display from public.vault_profiles where user_id=(select owner_id from public.vaults where id=l.vault_id);
 return query select rid,(select name from public.vaults where id=l.vault_id),coalesce(owner_display,'Workspace owner'),l.expires_at;
end; $$;

create or replace function public.list_onespace_access_requests(p_vault_id uuid)
returns table(request_id uuid,requester_id uuid,display_name text,username text,requested_at timestamptz,status text)
language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or not exists(select 1 from public.vaults where id=p_vault_id and owner_id=auth.uid()) then raise exception 'Only the workspace owner can view access requests'; end if;
 return query select r.id,r.requester_id,p.display_name,p.username,r.created_at,r.status
 from public.onespace_access_requests r join public.vault_profiles p on p.user_id=r.requester_id
 where r.vault_id=p_vault_id and r.status='pending' order by r.created_at desc;
end; $$;

create or replace function public.count_onespace_access_requests(p_vault_id uuid)
returns integer language plpgsql security definer set search_path=public as $$
declare n integer;
begin
 if auth.uid() is null or not exists(select 1 from public.vaults where id=p_vault_id and owner_id=auth.uid()) then raise exception 'Only the workspace owner can view access requests'; end if;
 select count(*)::integer into n from public.onespace_access_requests where vault_id=p_vault_id and status='pending'; return coalesce(n,0);
end; $$;

create or replace function public.decide_onespace_access_request(p_request_id uuid,p_approve boolean)
returns uuid language plpgsql security definer set search_path=public as $$
declare r public.onespace_access_requests%rowtype;
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 select * into r from public.onespace_access_requests where id=p_request_id for update;
 if r.id is null then raise exception 'Access request not found'; end if;
 if not exists(select 1 from public.vaults where id=r.vault_id and owner_id=auth.uid()) then raise exception 'Only the workspace owner can decide this request'; end if;
 if r.status<>'pending' then raise exception 'This request has already been handled'; end if;
 update public.onespace_access_requests set status=case when p_approve then 'approved' else 'declined' end,decided_at=now(),decided_by=auth.uid() where id=r.id;
 if p_approve then insert into public.vault_members(vault_id,user_id,role) values(r.vault_id,r.requester_id,'member') on conflict(vault_id,user_id) do nothing; end if;
 return r.vault_id;
end; $$;

revoke all on function public.join_workspace_by_share_invite(text,text) from public,anon,authenticated;
revoke all on function public.create_onespace_approval_invite(uuid) from public,anon;
revoke all on function public.request_onespace_workspace_access(text,text,text) from public,anon;
revoke all on function public.list_onespace_access_requests(uuid) from public,anon;
revoke all on function public.count_onespace_access_requests(uuid) from public,anon;
revoke all on function public.decide_onespace_access_request(uuid,boolean) from public,anon;
grant execute on function public.create_onespace_approval_invite(uuid) to authenticated;
grant execute on function public.request_onespace_workspace_access(text,text,text) to authenticated;
grant execute on function public.list_onespace_access_requests(uuid) to authenticated;
grant execute on function public.count_onespace_access_requests(uuid) to authenticated;
grant execute on function public.decide_onespace_access_request(uuid,boolean) to authenticated;
