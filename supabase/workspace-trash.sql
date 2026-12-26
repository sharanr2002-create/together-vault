-- Together Space: reversible file deletion (Recently deleted / Undo).
-- Run once in Supabase SQL Editor.
alter table public.media_items add column if not exists trashed_at timestamptz;
create index if not exists media_items_vault_active_idx
 on public.media_items(vault_id, created_at desc) where trashed_at is null;
-- Members can soft-delete and restore files without removing the original storage object.
drop policy if exists "members move media" on public.media_items;
create policy "members move media" on public.media_items
 for update to authenticated
 using (public.is_vault_member(vault_id))
 with check (public.is_vault_member(vault_id));
