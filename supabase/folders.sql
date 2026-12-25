-- Work Together: shared named folders and nested folders
create table if not exists public.workspace_folders (
 id uuid primary key default gen_random_uuid(),
 vault_id uuid not null references public.vaults(id) on delete cascade,
 name text not null check (char_length(name) between 1 and 80),
 category text not null check (category in ('recent','images','videos','audio','documents')),
 parent_id uuid references public.workspace_folders(id) on delete cascade,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
alter table public.media_items add column if not exists folder_id uuid references public.workspace_folders(id) on delete set null;
create index if not exists workspace_folders_vault_parent_idx on public.workspace_folders(vault_id,parent_id);
create index if not exists media_items_folder_idx on public.media_items(folder_id);
alter table public.workspace_folders enable row level security;
drop policy if exists "members read workspace folders" on public.workspace_folders;
drop policy if exists "members create workspace folders" on public.workspace_folders;
drop policy if exists "members update workspace folders" on public.workspace_folders;
drop policy if exists "members delete workspace folders" on public.workspace_folders;
create policy "members read workspace folders" on public.workspace_folders for select to authenticated using(public.is_vault_member(vault_id));
create policy "members create workspace folders" on public.workspace_folders for insert to authenticated with check(public.is_vault_member(vault_id) and created_by=auth.uid() and (parent_id is null or exists(select 1 from public.workspace_folders p where p.id=parent_id and p.vault_id=vault_id)));
create policy "members update workspace folders" on public.workspace_folders for update to authenticated using(public.is_vault_member(vault_id)) with check(public.is_vault_member(vault_id));
create policy "members delete workspace folders" on public.workspace_folders for delete to authenticated using(public.is_vault_member(vault_id));
