-- User-entered bidding identity is separate from Upwork connection identifiers.
alter table public.upwork_profiles add column if not exists bidding_username text;
create or replace function public.set_bidding_profile_username(p_profile uuid,p_username text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_owner() then raise exception 'Owner required' using errcode='42501'; end if;
  if length(btrim(p_username))>100 or p_username ~ '[[:cntrl:]]' then
    raise exception 'Use at most 100 characters without control characters' using errcode='22023';
  end if;
  update public.upwork_profiles set bidding_username=nullif(btrim(p_username),'') where id=p_profile;
  if not found then raise exception 'Profile not found' using errcode='22023'; end if;
end;
$$;
revoke all on function public.set_bidding_profile_username(uuid,text) from public,anon;
grant execute on function public.set_bidding_profile_username(uuid,text) to authenticated;
create or replace function public.bidding_tracker_options()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object(
    'profiles',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'label',p.label,'profileUrl',p.public_profile_url,'username',p.bidding_username,'connected',p.revoked_at is null) order by p.label)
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
