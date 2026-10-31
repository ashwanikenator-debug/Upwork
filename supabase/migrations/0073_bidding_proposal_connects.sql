begin;
create table if not exists public.bidding_proposal_connects (
 profile_id uuid not null,entity_key text not null,
 spent_min integer not null check(spent_min>=0),spent_max integer not null check(spent_max>=spent_min),
 application_min integer not null check(application_min>=0 and application_min<=spent_min),
 application_max integer not null check(application_max>=application_min and application_max<=spent_max),
 issues text[] not null default '{}',fetched_at timestamptz not null,
 primary key(profile_id,entity_key),
 foreign key(profile_id,entity_key) references public.bidding_upwork_items(profile_id,entity_key)
);
alter table public.bidding_proposal_connects enable row level security;
drop policy if exists bidding_proposal_connects_read on public.bidding_proposal_connects;
create policy bidding_proposal_connects_read on public.bidding_proposal_connects for select to authenticated using(public.can_view_bidding_import(profile_id));
grant select on public.bidding_proposal_connects to authenticated;
grant all on public.bidding_proposal_connects to service_role;
create or replace function public.bidding_upwork_report(p_from date,p_to date,p_profile uuid default null,p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=public as $$
declare result jsonb;
begin
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>365 then raise exception 'Choose a date range of up to 366 days' using errcode='22023'; end if;
 if p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'Invalid page' using errcode='22023'; end if;
 with selected as materialized (
  select * from public.bidding_upwork_items where (p_profile is null or profile_id=p_profile)
   and occurred_at >= (p_from::timestamp at time zone 'Asia/Kolkata')
   and occurred_at < ((p_to+1)::timestamp at time zone 'Asia/Kolkata')
 ), summary as (
  select profile_id,count(*) filter(where source='bid') bids,count(*) filter(where source='direct_enquiry') direct_messages,
   count(*) filter(where source='invitation') invitations,
   count(*) filter(where source='invitation' and date_basis='proposal_created') invitation_responses,
   count(*) filter(where not source_verified) provisional
  from selected group by profile_id
 ), totals as (
  select count(*) filter(where source='bid') bids,count(*) filter(where source='direct_enquiry') direct_messages,
   count(*) filter(where source='invitation') invitations,
   count(*) filter(where source='invitation' and date_basis='proposal_created') invitation_responses,
   count(*) filter(where not source_verified) provisional
  from selected
 ) select jsonb_build_object(
  'totals',(select to_jsonb(t) from totals t),
  'profiles',coalesce((select jsonb_agg(to_jsonb(s)) from summary s),'[]'::jsonb),
  'undatedInvitations',(select count(*) from public.bidding_upwork_items where source='invitation' and occurred_at is null and (p_profile is null or profile_id=p_profile)),
  'coverage',coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('proposals_complete',c.proposals_complete and c.period_start<=p_from and c.period_end>=p_to,'invitations_complete',c.invitations_complete and c.period_start<=p_from and c.period_end>=p_to,'direct_complete',c.direct_complete and c.period_start<=p_from and c.period_end>=p_to,'issues',c.issues || case when c.period_start>p_from or c.period_end<p_to then array['Selected dates extend beyond this import. Totals include saved records only; uncovered dates are not zero.'] else array[]::text[] end)) from public.bidding_import_coverage c where period_start<=p_to and period_end>=p_from and (p_profile is null or profile_id=p_profile)),'[]'::jsonb),
  'items',coalesce((select jsonb_agg(to_jsonb(i)) from (select selected.*,(select to_jsonb(pc) from public.bidding_proposal_connects pc where pc.profile_id=selected.profile_id and pc.entity_key=selected.entity_key) connects from selected order by occurred_at desc,profile_id,entity_key limit 100 offset p_offset) i),'[]'::jsonb),
  'itemCount',(select count(*) from selected)
 ) into result;
 return result;
end;
$$;
revoke all on function public.bidding_upwork_report(date,date,uuid,integer) from public,anon;
grant execute on function public.bidding_upwork_report(date,date,uuid,integer) to authenticated;
notify pgrst,'reload schema';


commit;
