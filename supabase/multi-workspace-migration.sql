-- Work Together account + multi-workspace migration
-- Run once in Supabase SQL Editor. Existing vaults and files are retained.

-- Allow one user account to join multiple workspaces.
create or replace function public.create_private_vault(p_name text,p_access_code text)
returns uuid language plpgsql security definer set search_path=public,extensions as $$
declare new_id uuid;
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 if length(trim(p_name)) not between 1 and 60 then raise exception 'Workspace name must be 1–60 characters'; end if;
 if length(p_access_code)<8 then raise exception 'Access code must contain at least 8 characters'; end if;
 insert into public.vaults(name,owner_id,access_code_hash) values(trim(p_name),auth.uid(),crypt(p_access_code,gen_salt('bf'))) returning id into new_id;
 insert into public.vault_members(vault_id,user_id,role) values(new_id,auth.uid(),'owner');
 return new_id;
end; $$;

create or replace function public.join_private_vault(p_access_code text)
returns uuid language plpgsql security definer set search_path=public,extensions as $$
declare found_id uuid;
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 select id into found_id from public.vaults where access_code_hash=crypt(p_access_code,access_code_hash) limit 1;
 if found_id is null then raise exception 'That access code is not valid'; end if;
 insert into public.vault_members(vault_id,user_id,role) values(found_id,auth.uid(),'member')
 on conflict(vault_id,user_id) do nothing;
 return found_id;
end; $$;

grant execute on function public.create_private_vault(text,text) to authenticated;
grant execute on function public.join_private_vault(text) to authenticated;

-- Username/password accounts use a deterministic internal email alias.
-- Disable Confirm email in Supabase Auth settings because users do not receive this alias.
-- Do not expose vault_profiles to unauthenticated users.
alter table public.vault_profiles alter column username set not null;
create unique index if not exists vault_profiles_username_lower_idx on public.vault_profiles(lower(username));

do $$
begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='media_items') then
  alter publication supabase_realtime add table public.media_items;
 end if;
end $$;
