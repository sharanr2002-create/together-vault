-- Enable live updates for shared files in Work Together.
-- Run once in the Supabase SQL Editor.
do $$
begin
 if not exists (
   select 1 from pg_publication_tables
   where pubname='supabase_realtime'
     and schemaname='public'
     and tablename='media_items'
 ) then
   alter publication supabase_realtime add table public.media_items;
 end if;
end $$;
