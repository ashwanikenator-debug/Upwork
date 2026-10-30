-- Full-scope owners/managers must not evaluate per-room delegated access first.
-- Preserve every non-management branch, including observers and TL oversight.
create or replace function public.can_see_target(p_type public.assignment_target,p_id text) returns boolean
language sql stable security definer set search_path=public as $$
 select case
  when public.inbox_scope()='all' then true
  when p_type='room' and (public.room_team_lead(p_id)=auth.uid() or public.is_chat_observer(p_id)) then true
  when p_type='room' and public.has_room_grant(p_id) then true
  else case public.inbox_scope()
   when 'assigned' then exists(select 1 from public.assignments a where a.target_type=p_type and a.target_id=p_id and a.assigned_to=auth.uid())
   when 'assigned_or_unassigned' then not exists(select 1 from public.assignments a where a.target_type=p_type and a.target_id=p_id)
    or exists(select 1 from public.assignments a where a.target_type=p_type and a.target_id=p_id and a.assigned_to=auth.uid())
   else false end end;
$$;

create or replace function public.visible_room_ids(p_user_id uuid default auth.uid()) returns setof text
language plpgsql stable security definer set search_path=public as $$
begin
 if public.inbox_scope()='all' then
   return query select r.room_id from public.up_rooms r;
   return;
 end if;
 return query
  select rp.room_id from public.room_profiles rp join public.profile_grants pg on pg.profile_id=rp.profile_id
    join public.app_users u on u.id=pg.user_id and u.is_active where pg.user_id=p_user_id
  union select rg.room_id from public.room_grants rg join public.app_users u on u.id=rg.user_id and u.is_active where rg.user_id=p_user_id
  union select a.target_id from public.assignments a where a.target_type='room' and a.assigned_to=p_user_id
    and public.inbox_scope() in ('assigned','assigned_or_unassigned')
  union select r.room_id from public.up_rooms r where public.inbox_scope()='assigned_or_unassigned'
    and not exists(select 1 from public.assignments a where a.target_type='room' and a.target_id=r.room_id)
  union select r.room_id from public.up_rooms r where public.room_team_lead(r.room_id)=p_user_id
  union select o.room_id from public.chat_observers o where o.user_id=p_user_id and public.is_chat_observer(o.room_id,p_user_id);
end;
$$;

create or replace view public.v_profile_room_counts as
  with visible as materialized (select public.visible_room_ids() as room_id)
  select p.id as profile_id,p.label as profile_label,
    count(r.room_id) as room_count,count(r.room_id) filter (where r.num_unread>0) as unread_rooms
  from public.upwork_profiles p
  left join public.room_profiles rp on rp.profile_id=p.id and rp.room_id in (select room_id from visible)
  left join public.up_rooms r on r.room_id=rp.room_id and upper(r.contract_status) in ('ACTIVE','PAUSED')
  where p.revoked_at is null and p.id in (select public.visible_profile_ids())
  group by p.id,p.label;
notify pgrst,'reload schema';
