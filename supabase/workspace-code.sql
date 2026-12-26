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
