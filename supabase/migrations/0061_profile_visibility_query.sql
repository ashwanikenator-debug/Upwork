-- Preserve profile access exactly, but resolve room-based access once per room
-- rather than repeatedly for every profile/room association.
create or replace function public.visible_profile_ids(p_user_id uuid default auth.uid())
returns setof uuid language plpgsql stable security definer set search_path=public as $$
begin
  if public.is_staff() then
    return query select p.id from public.upwork_profiles p where p.revoked_at is null;
    return;
  end if;
  return query
  with accessible_rooms as materialized (
    select r.room_id from public.up_rooms r where public.room_team_lead(r.room_id)=p_user_id
    union select a.target_id from public.assignments a where a.target_type='room' and a.assigned_to=p_user_id
    union select o.room_id from public.chat_observers o where o.user_id=p_user_id and public.is_chat_observer(o.room_id,p_user_id)
  ), granted_profiles as (
    select g.profile_id from public.profile_grants g where g.user_id=p_user_id
    union select g.profile_id from public.room_grants g where g.user_id=p_user_id
    union select rp.profile_id from public.room_profiles rp join accessible_rooms a on a.room_id=rp.room_id
  )
  select p.id from public.upwork_profiles p join granted_profiles g on g.profile_id=p.id where p.revoked_at is null;
end;
$$;
notify pgrst, 'reload schema';
