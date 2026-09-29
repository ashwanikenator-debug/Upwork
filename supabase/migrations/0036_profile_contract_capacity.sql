-- ============================================================================
-- 0036_profile_contract_capacity.sql
-- Per-profile active/paused contract counts and real weekly hourly capacity.
-- ============================================================================

drop view if exists public.v_profile_contract_capacity;

create view public.v_profile_contract_capacity as
  select
    p.id as profile_id,
    p.label as profile_label,
    count(c.contract_id) filter (
      where upper(c.status) = 'ACTIVE'
    ) as active_contracts,
    count(c.contract_id) filter (
      where upper(c.status) = 'PAUSED'
    ) as paused_contracts,
    count(c.contract_id) filter (
      where upper(c.status) = 'ACTIVE'
        and upper(coalesce(c.contract_type, '')) like '%HOURLY%'
    ) as active_hourly_contracts,
    count(c.weekly_hours_limit) filter (
      where upper(c.status) = 'ACTIVE'
        and upper(coalesce(c.contract_type, '')) like '%HOURLY%'
    ) as hourly_contracts_with_limit,
    coalesce(sum(c.weekly_hours_limit) filter (
      where upper(c.status) = 'ACTIVE'
        and upper(coalesce(c.contract_type, '')) like '%HOURLY%'
    ), 0)::numeric as weekly_hours_available
  from public.upwork_profiles p
  left join public.up_contracts c
    on c.org_uid = p.org_uid
   and (
     -- Owners and managers need the complete profile-level picture, including
     -- a live contract whose chat has not appeared in the mirror yet.
     public.is_staff()
     -- Everyone else remains thread-scoped: a per-chat grant must never reveal
     -- the capacity of the rest of that Upwork profile.
     or exists (
       select 1
       from public.room_profiles rp
       join public.up_rooms r
         on r.room_id = rp.room_id
        and r.contract_id = c.contract_id
       where rp.profile_id = p.id
         and public.can_see_target('room', rp.room_id)
     )
   )
  where p.revoked_at is null
    and p.id in (select public.visible_profile_ids())
  group by p.id, p.label;

comment on view public.v_profile_contract_capacity is
  'Visible per-profile contract counts and summed active hourly weekly limits. Staff see the full org; other roles see only contracts linked to visible rooms.';

grant select on public.v_profile_contract_capacity to authenticated, anon;
