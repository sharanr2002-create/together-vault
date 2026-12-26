-- Together Space: owner-controlled workspace access-code display and reset.
-- Run once in Supabase SQL Editor. Existing bcrypt hashes cannot be reversed,
-- so older workspaces must reset their code once before it can be displayed.
-- Plaintext invite codes are kept in a separate table with no client table grants.

create table if not exists public.vault_access_codes (
 vault_id uuid primary key references public.vaults(id) on delete cascade,
 access_code text not null,
 updated_at timestamptz not null default now()
);
alter table public.vault_access_codes enable row level security;
revoke all on public.vault_access_codes from anon,authenticated;

create or replace function public.get_vault_access_code(p_vault_id uuid)
returns text
language plpgsql
security definer
set search_path=public
as $$
declare result_code text;
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 if not exists(select 1 from public.vaults where id=p_vault_id and owner_id=auth.uid()) then
  raise exception 'Only the workspace owner can view its access code';
 end if;
 select access_code into result_code from public.vault_access_codes where vault_id=p_vault_id;
 return result_code;
end;
$$;

create or replace function public.reset_vault_access_code(p_vault_id uuid,p_new_access_code text)
returns text
language plpgsql
security definer
set search_path=public,extensions
as $$
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 if p_new_access_code is null or length(p_new_access_code)<8 then
  raise exception 'Access code must contain at least 8 characters';
 end if;
 update public.vaults
 set access_code_hash=crypt(p_new_access_code,gen_salt('bf'))
 where id=p_vault_id and owner_id=auth.uid();
 if not found then raise exception 'Only the workspace owner can reset its access code'; end if;
 insert into public.vault_access_codes(vault_id,access_code,updated_at)
 values(p_vault_id,p_new_access_code,now())
 on conflict(vault_id) do update set access_code=excluded.access_code,updated_at=now();
 return p_new_access_code;
end;
$$;

revoke all on function public.get_vault_access_code(uuid) from public;
revoke all on function public.reset_vault_access_code(uuid,text) from public;
grant execute on function public.get_vault_access_code(uuid) to authenticated;
grant execute on function public.reset_vault_access_code(uuid,text) to authenticated;


-- Automatic rotating workspace invite codes (8 digits, every 3 minutes).
-- The invite URL contains the current code, so it must be opened before the next rotation.
alter table public.vault_access_codes
 add column if not exists auto_rotate boolean not null default true;

-- Backfill workspaces that pre-date visible invite-code storage, without changing
-- the current code for workspaces that already have a saved invite code.
do $$
declare v record; new_code text;
begin
 for v in select id from public.vaults where not exists
  (select 1 from public.vault_access_codes c where c.vault_id=public.vaults.id)
 loop
  new_code:=lpad((floor(random()*100000000))::bigint::text,8,'0');
  update public.vaults set access_code_hash=crypt(new_code,gen_salt('bf')) where id=v.id;
  insert into public.vault_access_codes(vault_id,access_code,auto_rotate)
  values(v.id,new_code,true);
 end loop;
end;
$$;

create or replace function public.get_vault_auto_rotate(p_vault_id uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare enabled boolean;
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 if not exists(select 1 from public.vaults where id=p_vault_id and owner_id=auth.uid()) then
  raise exception 'Only the workspace owner can view this setting';
 end if;
 select auto_rotate into enabled from public.vault_access_codes where vault_id=p_vault_id;
 return coalesce(enabled,false);
end; $$;

create or replace function public.set_vault_auto_rotate(p_vault_id uuid,p_enabled boolean)
returns boolean language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 if not exists(select 1 from public.vaults where id=p_vault_id and owner_id=auth.uid()) then
  raise exception 'Only the workspace owner can change this setting';
 end if;
 update public.vault_access_codes set auto_rotate=coalesce(p_enabled,false),updated_at=now()
 where vault_id=p_vault_id;
 if not found then raise exception 'Workspace access code is not initialized'; end if;
 return p_enabled;
end; $$;

create or replace function public.rotate_workspace_invite_codes()
returns void language plpgsql security definer set search_path=public,extensions as $$
declare v record; new_code text;
begin
 for v in select vault_id from public.vault_access_codes where auto_rotate=true
 loop
  new_code:=lpad((floor(random()*100000000))::bigint::text,8,'0');
  update public.vaults set access_code_hash=crypt(new_code,gen_salt('bf')) where id=v.vault_id;
  update public.vault_access_codes set access_code=new_code,updated_at=now() where vault_id=v.vault_id;
 end loop;
end; $$;

revoke all on function public.get_vault_auto_rotate(uuid) from public,anon;
revoke all on function public.set_vault_auto_rotate(uuid,boolean) from public,anon;
revoke all on function public.rotate_workspace_invite_codes() from public,anon,authenticated;
grant execute on function public.get_vault_auto_rotate(uuid) to authenticated;
grant execute on function public.set_vault_auto_rotate(uuid,boolean) to authenticated;

create extension if not exists pg_cron with schema pg_catalog;
do $$
begin
 if exists(select 1 from cron.job where jobname='together-space-rotate-invite-codes') then
  perform cron.unschedule('together-space-rotate-invite-codes');
 end if;
end; $$;
select cron.schedule('together-space-rotate-invite-codes','*/3 * * * *',
 'select public.rotate_workspace_invite_codes();');
