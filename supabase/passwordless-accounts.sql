-- Run this migration once in the Together Vault Supabase SQL Editor.
-- Also enable Authentication > Providers > Anonymous in the Supabase dashboard.
create table if not exists public.vault_profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null check(char_length(display_name) between 1 and 60),
 username text not null unique check(username ~ '^[a-z0-9_]{3,24}$'),
 created_at timestamptz not null default now()
);
alter table public.vault_profiles enable row level security;
drop policy if exists "users read own profile" on public.vault_profiles;
drop policy if exists "users create own profile" on public.vault_profiles;
drop policy if exists "users update own profile" on public.vault_profiles;
create policy "users read own profile" on public.vault_profiles for select to authenticated using(user_id=auth.uid());
create policy "users create own profile" on public.vault_profiles for insert to authenticated with check(user_id=auth.uid());
create policy "users update own profile" on public.vault_profiles for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
