-- Together Space: remember the most recently opened file.
-- Safe additive migration: existing files and records are preserved.
alter table public.media_items
add column if not exists last_opened_at timestamptz;

create index if not exists media_items_vault_last_opened_idx
on public.media_items(vault_id, last_opened_at desc)
where last_opened_at is not null;
