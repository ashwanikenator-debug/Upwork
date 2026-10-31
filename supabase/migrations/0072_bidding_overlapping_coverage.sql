-- Preserve saved facts when the selected range overlaps an import.
-- Completeness remains false for uncovered dates. Existing invoker/RLS boundaries remain unchanged.
begin;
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
  'items',coalesce((select jsonb_agg(to_jsonb(i)) from (select * from selected order by occurred_at desc,profile_id,entity_key limit 100 offset p_offset) i),'[]'::jsonb),
  'itemCount',(select count(*) from selected)
 ) into result;
 return result;
end;
$$;
revoke all on function public.bidding_upwork_report(date,date,uuid,integer) from public,anon;
grant execute on function public.bidding_upwork_report(date,date,uuid,integer) to authenticated;
notify pgrst,'reload schema';

create or replace function public.bidding_connects_report(p_from date,p_to date,p_profile uuid default null)
returns jsonb language plpgsql stable security invoker set search_path=public as $$
declare result jsonb;
begin
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>365 then raise exception 'Invalid date range' using errcode='22023'; end if;
 with coverage as (select distinct on(profile_id) * from public.bidding_connects_coverage where period_start<=p_to and period_end>=p_from and (p_profile is null or profile_id=p_profile) order by profile_id,(period_start<=p_from and period_end>=p_to) desc,fetched_at desc),
 counts as (select profile_id,sum(spent_min) spent_min,sum(spent_max) spent_max,sum(returned_min) returned_min,sum(returned_max) returned_max from public.bidding_connects_daily where day between p_from and p_to group by profile_id)
 select jsonb_build_object('profiles',coalesce(jsonb_agg(jsonb_build_object('profile_id',c.profile_id,'spent_min',coalesce(n.spent_min,0),'spent_max',coalesce(n.spent_max,0),'returned_min',coalesce(n.returned_min,0),'returned_max',coalesce(n.returned_max,0),'complete',c.complete and c.period_start<=p_from and c.period_end>=p_to,'issues',c.issues || case when c.period_start>p_from or c.period_end<p_to then array['Selected dates extend beyond the imported wallet history. Recorded amounts are partial; uncovered dates are not zero.'] else array[]::text[] end,'fetched_at',c.fetched_at,'through_at',c.through_at)),'[]'::jsonb)) into result from coverage c left join counts n using(profile_id) where (c.complete and c.period_start<=p_from and c.period_end>=p_to) or n.profile_id is not null;
 return result;
end;
$$;
revoke all on function public.bidding_connects_report(date,date,uuid) from public,anon;
grant execute on function public.bidding_connects_report(date,date,uuid) to authenticated;
notify pgrst,'reload schema';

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
 'coverage',coalesce((select jsonb_agg(to_jsonb(x) || jsonb_build_object('complete',x.complete and x.period_start<=p_from and x.period_end>=p_to,'issues',x.issues || case when x.period_start>p_from or x.period_end<p_to then array['Selected dates extend beyond imported contract history. Project totals are partial.'] else array[]::text[] end)) from (
  select distinct on(profile_id) * from public.bidding_contract_coverage
  where period_start<=p_to and period_end>=p_from and (p_profile is null or profile_id=p_profile)
  order by profile_id,(period_start<=p_from and period_end>=p_to) desc,fetched_at desc
 ) x),'[]'::jsonb));
end;
$$;
revoke all on function public.bidding_conversion_report(date,date,uuid) from public,anon;
grant execute on function public.bidding_conversion_report(date,date,uuid) to authenticated;
notify pgrst,'reload schema';

commit;
