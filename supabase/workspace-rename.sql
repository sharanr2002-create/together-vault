-- Allow only the owner of a workspace to rename it.
-- Safe to run more than once.
drop policy if exists "vault owners update own vault" on public.vaults;
create policy "vault owners update own vault"
on public.vaults
for update
to authenticated
using (owner_id = auth.uid())
with check (owner_id = auth.uid());
