-- OneSpace: allow previously approved members to request access again
-- after the workspace owner has removed their membership.
-- Safe to run on existing installations; does not delete workspace content.

create or replace function public.request_onespace_workspace_access(
    p_token text,
    p_share_id text,
    p_code text
)
returns table(
    request_id uuid,
    workspace_name text,
    owner_name text,
    expires_at timestamptz
)
language plpgsql
security definer
set search_path=public,extensions
as $$
declare
    l public.onespace_invite_links%rowtype;
    owner_display text;
    rid uuid;
begin
    if auth.uid() is null then
        raise exception 'Sign in to your OneSpace account first';
    end if;

    if coalesce(auth.jwt()->>'is_anonymous','false')='true' then
        raise exception 'Create your own OneSpace account or sign in before requesting access';
    end if;

    select *
    into l
    from public.onespace_invite_links
    where token_hash = encode(digest(coalesce(p_token,''),'sha256'),'hex')
    order by created_at desc
    limit 1;

    if l.id is null or l.expires_at <= now() then
        raise exception 'This invitation or its 15-minute code validity has expired. Ask the owner for a new link.';
    end if;

    if upper(trim(coalesce(p_share_id,''))) <> upper(l.share_id)
       or trim(coalesce(p_code,'')) <> l.access_code then
        raise exception 'The Shared ID or invitation code does not match this link.';
    end if;

    if not exists (
        select 1
        from public.vaults as v
        join public.vault_profiles as p on p.user_id = v.owner_id
        where v.id = l.vault_id
          and p.share_id = l.share_id
    ) then
        raise exception 'This invitation is no longer valid.';
    end if;

    if exists (
        select 1
        from public.vault_members as vm
        where vm.vault_id = l.vault_id
          and vm.user_id = auth.uid()
    ) then
        raise exception 'You already have access to this workspace';
    end if;

    select r.id
    into rid
    from public.onespace_access_requests as r
    where r.vault_id = l.vault_id
      and r.requester_id = auth.uid()
      and r.status = 'pending';

    if rid is null then
        insert into public.onespace_access_requests(
            vault_id, requester_id, status
        )
        values (l.vault_id, auth.uid(), 'pending')
        on conflict (vault_id, requester_id) do update
            set status = 'pending',
                created_at = now(),
                decided_at = null,
                decided_by = null
            where public.onespace_access_requests.status
                in ('declined', 'expired', 'approved')
        returning id into rid;
    end if;

    if rid is null then
        raise exception 'An access request is already pending for this workspace';
    end if;

    select vp.display_name
    into owner_display
    from public.vault_profiles as vp
    where vp.user_id = (
        select v.owner_id
        from public.vaults as v
        where v.id = l.vault_id
    );

    return query
    select
        rid,
        (select v.name from public.vaults as v where v.id = l.vault_id),
        coalesce(owner_display, 'Workspace owner'),
        l.expires_at;
end;
$$;

revoke all on function public.request_onespace_workspace_access(text,text,text)
from public, anon;

grant execute on function public.request_onespace_workspace_access(text,text,text)
to authenticated;
