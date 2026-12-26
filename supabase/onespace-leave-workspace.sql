-- OneSpace: allow a member to leave a shared workspace without deleting their account.
-- Workspace content, folders, notes and storage objects are not deleted.
create or replace function public.onespace_leave_workspace(p_vault_id uuid)
returns boolean
language plpgsql
security definer
set search_path=public
as $$
begin
 if auth.uid() is null then
  raise exception 'Please sign in first';
 end if;

 if exists (
  select 1 from public.vaults as v
  where v.id=p_vault_id and v.owner_id=auth.uid()
 ) then
  raise exception 'Workspace owner cannot leave until ownership is transferred from the My Workspaces page';
 end if;

 delete from public.vault_members as vm
 where vm.vault_id=p_vault_id
   and vm.user_id=auth.uid();

 if not found then
  raise exception 'You are not a member of this workspace';
 end if;

 return true;
end;
$$;

revoke all on function public.onespace_leave_workspace(uuid) from public, anon;
grant execute on function public.onespace_leave_workspace(uuid) to authenticated;
