-- Run this entire script in the SQL Editor of a NEW Supabase project for Together Vault.
-- Create a PRIVATE Storage bucket named vault-media before using uploads.
create extension if not exists pgcrypto;

create table if not exists public.vaults (
 id uuid primary key default gen_random_uuid(),
 name text not null check (char_length(name) between 1 and 60),
 owner_id uuid not null references auth.users(id) on delete cascade,
 access_code_hash text not null,
 created_at timestamptz not null default now()
);
create table if not exists public.vault_members (
 vault_id uuid not null references public.vaults(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 role text not null default 'member' check (role in ('owner','member')),
 joined_at timestamptz not null default now(),
 primary key(vault_id,user_id)
);
create table if not exists public.media_items (
 id uuid primary key default gen_random_uuid(),
 vault_id uuid not null references public.vaults(id) on delete cascade,
 file_name text not null,
 storage_path text not null unique,
 media_type text not null,
 byte_size bigint not null check(byte_size>=0),
 uploader_id uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
create index if not exists media_items_vault_created_idx on public.media_items(vault_id,created_at desc);

create or replace function public.is_vault_member(check_vault uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.vault_members where vault_id=check_vault and user_id=auth.uid());
$$;
revoke all on function public.is_vault_member(uuid) from public;
grant execute on function public.is_vault_member(uuid) to authenticated;

alter table public.vaults enable row level security;
alter table public.vault_members enable row level security;
alter table public.media_items enable row level security;

create policy "vault members read vault" on public.vaults for select to authenticated using(public.is_vault_member(id));
create policy "members read own vault memberships" on public.vault_members for select to authenticated using(user_id=auth.uid() or public.is_vault_member(vault_id));
create policy "members read media" on public.media_items for select to authenticated using(public.is_vault_member(vault_id));
create policy "members add media" on public.media_items for insert to authenticated with check(uploader_id=auth.uid() and public.is_vault_member(vault_id));
create policy "members delete media" on public.media_items for delete to authenticated using(public.is_vault_member(vault_id));

create or replace function public.create_private_vault(p_name text,p_access_code text)
returns uuid language plpgsql security definer set search_path=public,extensions as $$
declare new_id uuid;
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 if length(trim(p_name)) not between 1 and 60 then raise exception 'Vault name must be 1–60 characters'; end if;
 if length(p_access_code)<8 then raise exception 'Access code must contain at least 8 characters'; end if;
 if exists(select 1 from public.vault_members where user_id=auth.uid()) then raise exception 'This account already belongs to a vault'; end if;
 insert into public.vaults(name,owner_id,access_code_hash) values(trim(p_name),auth.uid(),crypt(p_access_code,gen_salt('bf'))) returning id into new_id;
 insert into public.vault_members(vault_id,user_id,role) values(new_id,auth.uid(),'owner');
 return new_id;
end; $$;

create or replace function public.join_private_vault(p_access_code text)
returns uuid language plpgsql security definer set search_path=public,extensions as $$
declare found_id uuid;
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 if exists(select 1 from public.vault_members where user_id=auth.uid()) then raise exception 'This account already belongs to a vault'; end if;
 select id into found_id from public.vaults where access_code_hash=crypt(p_access_code,access_code_hash) limit 1;
 if found_id is null then raise exception 'That access code is not valid'; end if;
 insert into public.vault_members(vault_id,user_id,role) values(found_id,auth.uid(),'member');
 return found_id;
end; $$;
revoke all on function public.create_private_vault(text,text) from public;
revoke all on function public.join_private_vault(text) from public;
grant execute on function public.create_private_vault(text,text) to authenticated;
grant execute on function public.join_private_vault(text) to authenticated;

-- Storage object names must start with the vault UUID as the first folder.
create policy "vault members read stored media" on storage.objects for select to authenticated
using(bucket_id='vault-media' and public.is_vault_member(((storage.foldername(name))[1])::uuid));
create policy "vault members upload stored media" on storage.objects for insert to authenticated
with check(bucket_id='vault-media' and public.is_vault_member(((storage.foldername(name))[1])::uuid));
create policy "vault members delete stored media" on storage.objects for delete to authenticated
using(bucket_id='vault-media' and public.is_vault_member(((storage.foldername(name))[1])::uuid));


-- Password-free, device-persisted accounts for Together Vault.
-- Enable Anonymous Sign-Ins in Supabase Dashboard > Authentication > Providers > Anonymous.
create table if not exists public.vault_profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null check(char_length(display_name) between 1 and 60),
 username text not null unique check(username ~ '^[a-z0-9_]{3,24}$'),
 created_at timestamptz not null default now()
);
alter table public.vault_profiles enable row level security;
create policy "users read own profile" on public.vault_profiles for select to authenticated using(user_id=auth.uid());
create policy "users create own profile" on public.vault_profiles for insert to authenticated with check(user_id=auth.uid());
create policy "users update own profile" on public.vault_profiles for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());


-- Workspace rename permission: owners only.
drop policy if exists "vault owners update own vault" on public.vaults;
create policy "vault owners update own vault" on public.vaults for update to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());
