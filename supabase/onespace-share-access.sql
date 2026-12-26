-- OneSpace permanent Share IDs and account-based workspace invitations.
-- Run once in Supabase SQL Editor. Existing profiles, memberships and files are preserved.
create extension if not exists pgcrypto;
create extension if not exists pg_cron with schema pg_catalog;
create table if not exists public.vault_access_codes (
 vault_id uuid primary key references public.vaults(id) on delete cascade,
 access_code text not null,
 updated_at timestamptz not null default now(),
 auto_rotate boolean not null default true
);
alter table public.vault_access_codes enable row level security;
revoke all on public.vault_access_codes from anon,authenticated;
alter table public.vault_access_codes add column if not exists auto_rotate boolean not null default true;
alter table public.vault_access_codes add column if not exists previous_code text;
alter table public.vault_access_codes add column if not exists previous_expires_at timestamptz;

create or replace function public.generate_onespace_invite_code()
returns text language plpgsql volatile set search_path=public as $$
declare candidate text;
begin
 loop
  candidate:=lpad((floor(random()*100000000))::bigint::text,8,'0');
  exit when not exists(
   select 1 from public.vault_access_codes c
   where c.access_code=candidate or (c.previous_code=candidate and c.previous_expires_at>now())
  );
 end loop;
 return candidate;
end;
$$;
revoke all on function public.generate_onespace_invite_code() from public,anon,authenticated;

create or replace function public.generate_onespace_share_id()
returns text language plpgsql volatile
set search_path=public,extensions as $$
declare candidate text;
begin
 loop
  candidate := 'OS-' || lpad((floor(random()*100000000))::bigint::text,8,'0');
  exit when not exists(select 1 from public.vault_profiles where share_id=candidate);
 end loop;
 return candidate;
end;
$$;

alter table public.vault_profiles add column if not exists share_id text;
update public.vault_profiles set share_id=public.generate_onespace_share_id() where share_id is null;
alter table public.vault_profiles alter column share_id set not null;
create unique index if not exists vault_profiles_share_id_uidx on public.vault_profiles(share_id);

create or replace function public.ensure_onespace_share_id()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if tg_op='UPDATE' then
  new.share_id:=old.share_id;
 else
  new.share_id:=public.generate_onespace_share_id();
 end if;
 return new;
end;
$$;
drop trigger if exists vault_profiles_share_id_trigger on public.vault_profiles;
create trigger vault_profiles_share_id_trigger before insert or update on public.vault_profiles
for each row execute function public.ensure_onespace_share_id();

-- Initialize codes for any older workspace not yet in the invite-code registry.
do $init$
declare
 v record;
 new_code text;
begin
 for v in select id from public.vaults where not exists(select 1 from public.vault_access_codes c where c.vault_id=public.vaults.id)
 loop
  new_code:=public.generate_onespace_invite_code();
  update public.vaults set access_code_hash=crypt(new_code,gen_salt('bf')) where id=v.id;
  insert into public.vault_access_codes(vault_id,access_code,auto_rotate,updated_at) values(v.id,new_code,true,now());
 end loop;
end;
$init$;

alter table public.vault_access_codes add column if not exists previous_code text;
alter table public.vault_access_codes add column if not exists previous_expires_at timestamptz;

-- Convert every existing workspace to a fresh numeric 8-digit code and enforce rotation.
do $rotate$
declare
 v record;
 new_code text;
begin
 for v in select vault_id from public.vault_access_codes
 loop
  new_code:=public.generate_onespace_invite_code();
  update public.vaults set access_code_hash=crypt(new_code,gen_salt('bf')) where id=v.vault_id;
  update public.vault_access_codes
   set access_code=new_code,previous_code=null,previous_expires_at=null,
       auto_rotate=true,updated_at=now()
   where vault_id=v.vault_id;
 end loop;
end;
$rotate$;

-- Each code remains valid for four minutes from generation; the one-minute overlap
-- lets people use the previous code briefly after the next three-minute rotation.
create or replace function public.rotate_workspace_invite_codes()
returns void language plpgsql security definer set search_path=public,extensions as $$
declare
 v record;
 new_code text;
begin
 for v in select vault_id,access_code,updated_at from public.vault_access_codes where auto_rotate=true
 loop
  new_code:=public.generate_onespace_invite_code();
  update public.vaults set access_code_hash=crypt(new_code,gen_salt('bf')) where id=v.vault_id;
  update public.vault_access_codes
   set previous_code=v.access_code,previous_expires_at=v.updated_at+interval '4 minutes',
       access_code=new_code,updated_at=now()
   where vault_id=v.vault_id;
 end loop;
end;
$$;

create or replace function public.get_onespace_share_invite(p_vault_id uuid)
returns table(access_code text,code_updated_at timestamptz)
language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 if not exists(select 1 from public.vaults where id=p_vault_id and owner_id=auth.uid()) then
  raise exception 'Only the workspace owner can create invitations';
 end if;
 return query select c.access_code,c.updated_at from public.vault_access_codes c
 where c.vault_id=p_vault_id;
end;
$$;

create or replace function public.join_workspace_by_share_invite(p_share_id text,p_code text)
returns uuid language plpgsql security definer set search_path=public as $$
declare target_user uuid; target_vault uuid;
begin
 if auth.uid() is null then raise exception 'Please sign in to your OneSpace account first'; end if;
 if coalesce(auth.jwt()->>'is_anonymous','false')='true' then
  raise exception 'Please create your own OneSpace account before joining a shared workspace';
 end if;
 if p_share_id is null or p_code !~ '^[0-9]{8}$' then raise exception 'Enter a valid Share ID and 8-digit code'; end if;
 select user_id into target_user from public.vault_profiles where upper(share_id)=upper(trim(p_share_id));
 if target_user is null then raise exception 'Share ID not found'; end if;
 select c.vault_id into target_vault
 from public.vault_access_codes c join public.vaults v on v.id=c.vault_id
 where v.owner_id=target_user
   and (c.access_code=p_code or (c.previous_code=p_code and c.previous_expires_at>now()))
 order by c.updated_at desc limit 1;
 if target_vault is null then raise exception 'This invitation code has expired, is incorrect, or does not belong to that Share ID. Ask the workspace owner for the latest invitation.'; end if;
 if exists(select 1 from public.vault_members where vault_id=target_vault and user_id=auth.uid()) then
  return target_vault;
 end if;
 insert into public.vault_members(vault_id,user_id,role)
 values(target_vault,auth.uid(),'member') on conflict(vault_id,user_id) do nothing;
 return target_vault;
end;
$$;

revoke all on function public.generate_onespace_share_id() from public,anon,authenticated;
revoke all on function public.ensure_onespace_share_id() from public,anon,authenticated;
revoke all on function public.get_onespace_share_invite(uuid) from public,anon;
revoke all on function public.join_workspace_by_share_invite(text,text) from public,anon;
grant execute on function public.get_onespace_share_invite(uuid) to authenticated;
grant execute on function public.join_workspace_by_share_invite(text,text) to authenticated;

-- Recreate the existing three-minute scheduler using the new overlap-aware rotator.
do $cron$
begin
 if exists(select 1 from cron.job where jobname='together-space-rotate-invite-codes') then
  perform cron.unschedule('together-space-rotate-invite-codes');
 end if;
end;
$cron$;
select cron.schedule('together-space-rotate-invite-codes','*/3 * * * *',
 'select public.rotate_workspace_invite_codes();');

-- New workspaces start with a server-stored numeric invite code and rotate automatically.
create or replace function public.create_private_vault(p_name text,p_access_code text)
returns uuid language plpgsql security definer set search_path=public,extensions as $$
declare new_id uuid; initial_code text;
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 if length(trim(p_name)) not between 1 and 60 then raise exception 'Workspace name must be 1–60 characters'; end if;
 if exists(select 1 from public.vault_members where user_id=auth.uid()) then raise exception 'This account already belongs to a workspace'; end if;
 initial_code:=public.generate_onespace_invite_code();
 insert into public.vaults(name,owner_id,access_code_hash) values(trim(p_name),auth.uid(),crypt(initial_code,gen_salt('bf'))) returning id into new_id;
 insert into public.vault_access_codes(vault_id,access_code,auto_rotate,updated_at) values(new_id,initial_code,true,now());
 insert into public.vault_members(vault_id,user_id,role) values(new_id,auth.uid(),'owner');
 return new_id;
end;
$$;
revoke all on function public.create_private_vault(text,text) from public,anon;
grant execute on function public.create_private_vault(text,text) to authenticated;

-- Disable the old code-only join path: all new invitations require a Share ID and account.
revoke all on function public.join_private_vault(text) from public,anon,authenticated;

-- Invite codes are system-generated and rotation cannot be disabled or manually overridden.
revoke all on function public.reset_vault_access_code(uuid,text) from public,anon,authenticated;
revoke all on function public.set_vault_auto_rotate(uuid,boolean) from public,anon,authenticated;
