-- OneSpace account management: transfer ownership and safely delete member accounts.
-- Run this entire script in Supabase SQL Editor before using the new account controls.
-- No workspace, note, folder, media row or Storage object is deleted by account deletion.
alter table public.vaults drop constraint if exists vaults_owner_id_fkey;
alter table public.vaults add constraint vaults_owner_id_fkey foreign key(owner_id) references auth.users(id) on delete restrict;
alter table public.media_items alter column uploader_id drop not null;
alter table public.media_items drop constraint if exists media_items_uploader_id_fkey;
alter table public.media_items add constraint media_items_uploader_id_fkey foreign key(uploader_id) references auth.users(id) on delete set null;
alter table public.workspace_folders alter column created_by drop not null;
alter table public.workspace_folders drop constraint if exists workspace_folders_created_by_fkey;
alter table public.workspace_folders add constraint workspace_folders_created_by_fkey foreign key(created_by) references auth.users(id) on delete set null;
alter table public.workspace_notes alter column created_by drop not null;
alter table public.workspace_notes drop constraint if exists workspace_notes_created_by_fkey;
alter table public.workspace_notes add constraint workspace_notes_created_by_fkey foreign key(created_by) references auth.users(id) on delete set null;
alter table public.onespace_invite_links alter column created_by drop not null;
alter table public.onespace_invite_links drop constraint if exists onespace_invite_links_created_by_fkey;
alter table public.onespace_invite_links add constraint onespace_invite_links_created_by_fkey foreign key(created_by) references auth.users(id) on delete set null;
alter table public.onespace_access_requests drop constraint if exists onespace_access_requests_decided_by_fkey;
alter table public.onespace_access_requests add constraint onespace_access_requests_decided_by_fkey foreign key(decided_by) references auth.users(id) on delete set null;
create or replace function public.transfer_vault_ownership(p_vault_id uuid,p_new_owner_id uuid)
returns boolean language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 if p_new_owner_id is null or p_new_owner_id=auth.uid() then raise exception 'Choose another existing workspace member'; end if;
 if not exists(select 1 from public.vaults where id=p_vault_id and owner_id=auth.uid()) then raise exception 'Only the current workspace owner can transfer ownership'; end if;
 if not exists(select 1 from public.vault_members where vault_id=p_vault_id and user_id=p_new_owner_id) then raise exception 'The new owner must already be a member of this workspace'; end if;
 update public.vaults set owner_id=p_new_owner_id where id=p_vault_id and owner_id=auth.uid();
 update public.vault_members set role=case when user_id=p_new_owner_id then 'owner' else 'member' end where vault_id=p_vault_id and user_id in (auth.uid(),p_new_owner_id);
 return true;
end; $$;
revoke all on function public.transfer_vault_ownership(uuid,uuid) from public,anon;
grant execute on function public.transfer_vault_ownership(uuid,uuid) to authenticated;
