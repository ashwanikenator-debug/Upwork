-- ============================================================================
-- 0034_working_contract_inbox.sql — the operational inbox is active work
-- ============================================================================
-- The mirror deliberately retains ended and pre-contract conversations for
-- audit/history, but those rows are not work the agency can act on today. Keep
-- profile counts aligned with the inbox: ACTIVE + PAUSED only.
-- ============================================================================

update public.up_rooms
set contract_status = upper(trim(contract_status))
where contract_status is not null
  and contract_status <> upper(trim(contract_status));

create index if not exists up_rooms_working_contract_idx
  on public.up_rooms (latest_story_at desc)
  where upper(contract_status) in ('ACTIVE', 'PAUSED');

drop view if exists public.v_profile_room_counts;

create view public.v_profile_room_counts as
  select
    p.id    as profile_id,
    p.label as profile_label,
    count(r.room_id)                                 as room_count,
    count(r.room_id) filter (where r.num_unread > 0) as unread_rooms
  from public.upwork_profiles p
  left join public.room_profiles rp
    on rp.profile_id = p.id
   and public.can_see_target('room', rp.room_id)
  left join public.up_rooms r
    on r.room_id = rp.room_id
   and upper(r.contract_status) in ('ACTIVE', 'PAUSED')
  where p.revoked_at is null
    and p.id in (select public.visible_profile_ids())
  group by p.id, p.label;

comment on view public.v_profile_room_counts is
  'Per-viewer counts of ACTIVE and PAUSED contract conversations. Historical rooms remain stored but do not inflate the working inbox.';

drop view if exists public.v_profiles;

create view public.v_profiles as
  select
    p.id,
    p.label,
    p.upwork_user_name,
    p.org_name,
    p.org_role,
    p.send_requires_approval,
    (p.revoked_at is null) as is_active,
    p.connect_error,
    p.last_used_at,
    p.refreshed_at,
    (
      select count(*)
      from public.room_profiles rp
      join public.up_rooms r on r.room_id = rp.room_id
      where rp.profile_id = p.id
        and upper(r.contract_status) in ('ACTIVE', 'PAUSED')
    ) as room_count,
    (select count(*) from public.profile_grants pg where pg.profile_id = p.id) as member_count
  from public.upwork_profiles p
  where public.is_staff();

comment on view public.v_profiles is
  'Every connected Upwork profile for staff. room_count means ACTIVE + PAUSED contract conversations; historical rooms remain in the mirror.';

grant select on public.v_profile_room_counts, public.v_profiles to authenticated, anon;
