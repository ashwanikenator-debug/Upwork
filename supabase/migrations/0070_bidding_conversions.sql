-- Contract-start facts are separate from activity dates and immutable origins.
create table if not exists public.bidding_contracts (
 profile_id uuid not null references public.upwork_profiles(id),
 contract_id text not null, started_at timestamptz not null,
 job_id text, title text, status text, entity_key text,
 fetched_at timestamptz not null,
 primary key(profile_id,contract_id),
 foreign key(profile_id,entity_key) references public.bidding_upwork_items(profile_id,entity_key)
);
create table if not exists public.bidding_contract_coverage (
 profile_id uuid not null references public.upwork_profiles(id),
 period_start date not null,period_end date not null,complete boolean not null,
 issues text[] not null default '{}',fetched_at timestamptz not null,
 primary key(profile_id,period_start,period_end)
);
alter table public.bidding_contracts enable row level security;
alter table public.bidding_contract_coverage enable row level security;
drop policy if exists bidding_contracts_read on public.bidding_contracts;
create policy bidding_contracts_read on public.bidding_contracts for select to authenticated using(public.can_view_bidding_import(profile_id));
drop policy if exists bidding_contract_coverage_read on public.bidding_contract_coverage;
create policy bidding_contract_coverage_read on public.bidding_contract_coverage for select to authenticated using(public.can_view_bidding_import(profile_id));
grant select on public.bidding_contracts,public.bidding_contract_coverage to authenticated;
grant all on public.bidding_contracts,public.bidding_contract_coverage to service_role;
create or replace function public.bidding_conversion_report(p_from date,p_to date,p_profile uuid default null)
returns jsonb language plpgsql stable security invoker set search_path=public as $$
begin
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>365 then raise exception 'Invalid date range' using errcode='22023'; end if;
 return jsonb_build_object(
 'contracts',coalesce((select jsonb_agg(to_jsonb(x)) from (
  select c.*,i.source,i.source_verified,i.occurred_at activity_at
  from public.bidding_contracts c left join public.bidding_upwork_items i using(profile_id,entity_key)
  where (p_profile is null or c.profile_id=p_profile)
  and c.started_at >= (p_from::timestamp at time zone 'Asia/Kolkata')
  and c.started_at < ((p_to+1)::timestamp at time zone 'Asia/Kolkata')
 ) x),'[]'::jsonb),
 'coverage',coalesce((select jsonb_agg(to_jsonb(x)) from (
  select distinct on(profile_id) * from public.bidding_contract_coverage
  where period_start<=p_from and period_end>=p_to and (p_profile is null or profile_id=p_profile)
  order by profile_id,fetched_at desc
 ) x),'[]'::jsonb));
end;
$$;
revoke all on function public.bidding_conversion_report(date,date,uuid) from public,anon;
grant execute on function public.bidding_conversion_report(date,date,uuid) to authenticated;
notify pgrst,'reload schema';
