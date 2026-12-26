-- Allow a workspace owner to delete their own workspace.
-- The app only exposes this action after a fresh exact count confirms
-- the workspace contains zero media rows.
drop policy if exists "vault owners delete empty vaults" on public.vaults;
create policy "vault owners delete empty vaults"
on public.vaults
for delete
to authenticated
using (owner_id = auth.uid());
