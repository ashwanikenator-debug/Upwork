create table if not exists public.bidding_connects_daily (
 profile_id uuid not null references public.upwork_profiles(id),day date not null,
 spent_min integer not null check(spent_min>=0),spent_max integer not null check(spent_max>=spent_min),
 returned_min integer not null check(returned_min>=0),returned_max integer not null check(returned_max>=returned_min),
 primary key(profile_id,day)
);
create table if not exists public.bidding_connects_coverage (
 profile_id uuid not null references public.upwork_profiles(id),period_start date not null,period_end date not null,
 complete boolean not null,issues text[] not null default '{}',fetched_at timestamptz not null,through_at timestamptz not null,
 primary key(profile_id,period_start,period_end)
);
alter table public.bidding_connects_daily enable row level security;
alter table public.bidding_connects_coverage enable row level security;
drop policy if exists bidding_connects_read on public.bidding_connects_daily;
create policy bidding_connects_read on public.bidding_connects_daily for select to authenticated using(public.can_view_bidding_import(profile_id));
drop policy if exists bidding_connects_coverage_read on public.bidding_connects_coverage;
create policy bidding_connects_coverage_read on public.bidding_connects_coverage for select to authenticated using(public.can_view_bidding_import(profile_id));
grant select on public.bidding_connects_daily,public.bidding_connects_coverage to authenticated;
grant all on public.bidding_connects_daily,public.bidding_connects_coverage to service_role;
create or replace function public.bidding_connects_report(p_from date,p_to date,p_profile uuid default null)
returns jsonb language plpgsql stable security invoker set search_path=public as $$
declare result jsonb;
begin
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>365 then raise exception 'Invalid date range' using errcode='22023'; end if;
 with coverage as (select distinct on(profile_id) * from public.bidding_connects_coverage where period_start<=p_from and period_end>=p_to and (p_profile is null or profile_id=p_profile) order by profile_id,fetched_at desc),
 counts as (select profile_id,sum(spent_min) spent_min,sum(spent_max) spent_max,sum(returned_min) returned_min,sum(returned_max) returned_max from public.bidding_connects_daily where day between p_from and p_to group by profile_id)
 select jsonb_build_object('profiles',coalesce(jsonb_agg(jsonb_build_object('profile_id',c.profile_id,'spent_min',coalesce(n.spent_min,0),'spent_max',coalesce(n.spent_max,0),'returned_min',coalesce(n.returned_min,0),'returned_max',coalesce(n.returned_max,0),'complete',c.complete,'issues',c.issues,'fetched_at',c.fetched_at,'through_at',c.through_at)),'[]'::jsonb)) into result from coverage c left join counts n using(profile_id) where c.complete or n.profile_id is not null;
 return result;
end;
$$;
revoke all on function public.bidding_connects_report(date,date,uuid) from public,anon;
grant execute on function public.bidding_connects_report(date,date,uuid) to authenticated;
notify pgrst,'reload schema';
