-- Together Space workspace notes
-- Run once in Supabase Dashboard > SQL Editor for this project.
create table if not exists public.workspace_notes (
 id uuid primary key default gen_random_uuid(),
 vault_id uuid not null references public.vaults(id) on delete cascade,
 title text not null default 'Untitled note' check(char_length(title) between 1 and 120),
 content text not null default '',
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists workspace_notes_vault_updated_idx
 on public.workspace_notes(vault_id, updated_at desc);
alter table public.workspace_notes enable row level security;
drop policy if exists "members read workspace notes" on public.workspace_notes;
create policy "members read workspace notes" on public.workspace_notes
 for select to authenticated using(public.is_vault_member(vault_id));
drop policy if exists "members create workspace notes" on public.workspace_notes;
create policy "members create workspace notes" on public.workspace_notes
 for insert to authenticated with check(created_by=auth.uid() and public.is_vault_member(vault_id));
drop policy if exists "members update workspace notes" on public.workspace_notes;
create policy "members update workspace notes" on public.workspace_notes
 for update to authenticated using(public.is_vault_member(vault_id))
 with check(public.is_vault_member(vault_id));
drop policy if exists "members delete workspace notes" on public.workspace_notes;
create policy "members delete workspace notes" on public.workspace_notes
 for delete to authenticated using(public.is_vault_member(vault_id));
