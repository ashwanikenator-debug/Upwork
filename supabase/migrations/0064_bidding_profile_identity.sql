-- Public profile identity obtained from Upwork; no credential or permission changes.
alter table public.upwork_profiles add column if not exists public_profile_url text;
create or replace function public.bidding_tracker_options()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object(
    'profiles',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'label',p.label,'profileUrl',p.public_profile_url,'connected',p.revoked_at is null) order by p.label)
      from public.upwork_profiles p where
      (public.is_owner() and p.revoked_at is null) or exists(
        select 1 from public.bidding_profile_assignments a where a.profile_id=p.id and public.can_view_bidding_assignment(a.id)
      ) or (public.can_connect_bidding_profile() and exists(
        select 1 from public.bidding_profile_connections c where c.profile_id=p.id and c.manager_id=auth.uid()
      ))), '[]'::jsonb),
    'people',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',coalesce(u.full_name,u.email),'active',u.is_active,'role',m.bidding_role,'parentId',m.parent_id) order by u.full_name,u.email)
      from public.bidding_members m join public.app_users u on u.id=m.user_id
      where public.can_manage_bidding_person(u.id) or exists(
        select 1 from public.bidding_profile_assignments a where public.can_view_bidding_assignment(a.id)
        and (a.bidder_id=u.id or u.id=any(a.handler_ids))
      )), '[]'::jsonb)
  );
$$;
notify pgrst,'reload schema';
