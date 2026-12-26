-- OneSpace member directory and workspace access management.
-- Run this once in Supabase SQL Editor. It does not delete accounts or shared content.

create or replace function public.onespace_list_workspace_members(p_vault_id uuid)
returns table(user_id uuid,display_name text,username text,role text,joined_at timestamptz)
language plpgsql security definer set search_path=public
as $$
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 if not exists(select 1 from public.vault_members vm where vm.vault_id=p_vault_id and vm.user_id=auth.uid()) then
  raise exception 'You do not have access to this workspace';
 end if;
 return query
 select m.user_id,p.display_name,p.username,m.role,m.joined_at
 from public.vault_members m
 left join public.vault_profiles p on p.user_id=m.user_id
 where m.vault_id=p_vault_id
 order by case when m.role='owner' then 0 else 1 end,m.joined_at;
end;
$$;

create or replace function public.onespace_remove_workspace_member(p_vault_id uuid,p_user_id uuid)
returns boolean language plpgsql security definer set search_path=public
as $$
begin
 if auth.uid() is null then raise exception 'Please sign in first'; end if;
 if not exists(select 1 from public.vaults v where v.id=p_vault_id and v.owner_id=auth.uid()) then
  raise exception 'Only the workspace owner can remove access';
 end if;
 if p_user_id=auth.uid() then raise exception 'You cannot remove your own owner access here'; end if;
 delete from public.vault_members vm where vm.vault_id=p_vault_id and vm.user_id=p_user_id and vm.role<>'owner';
 if not found then raise exception 'Member not found or is the workspace owner'; end if;
 return true;
end;
$$;

revoke all on function public.onespace_list_workspace_members(uuid) from public,anon;
revoke all on function public.onespace_remove_workspace_member(uuid,uuid) from public,anon;
grant execute on function public.onespace_list_workspace_members(uuid) to authenticated;
grant execute on function public.onespace_remove_workspace_member(uuid,uuid) to authenticated;
