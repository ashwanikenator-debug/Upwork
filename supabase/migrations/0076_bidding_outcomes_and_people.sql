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
  'items',coalesce((select jsonb_agg(to_jsonb(i)) from (select selected.*,(select to_jsonb(pc) from public.bidding_proposal_connects pc where pc.profile_id=selected.profile_id and pc.entity_key=selected.entity_key) connects from selected order by occurred_at desc,profile_id,entity_key limit 100 offset p_offset) i),'[]'::jsonb),
  'itemCount',(select count(*) from selected),
  'statusOutcomes',coalesce((select jsonb_agg(to_jsonb(o)) from (select profile_id,source,count(*) filter(where upstream_status='Offered') as offered,count(*) filter(where upstream_status='Hired') as hired from selected where source_kind='proposal' group by profile_id,source) o),'[]'::jsonb)
 ) into result;
 return result;
end;
$$;
create or replace function public.bidding_activity_report(p_from date,p_to date,p_group text default 'manager',p_profile uuid default null,p_manager uuid default null,p_person uuid default null)
returns jsonb language plpgsql stable security invoker set search_path=public as $$
declare result jsonb;
begin
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>365 then raise exception 'Choose a date range of up to 366 days' using errcode='22023'; end if;
 if p_group is null or p_group not in ('manager','bidder','handler','profile','day') then raise exception 'Choose a report grouping' using errcode='22023'; end if;
 with visible as materialized (
  select *,coalesce(occurred_on,(created_at at time zone 'Asia/Kolkata')::date) as activity_date
  from public.bidding_records r
  where coalesce(occurred_on,(created_at at time zone 'Asia/Kolkata')::date) between p_from and p_to
    and (p_profile is null or r.profile_id=p_profile)
    and (p_manager is null or r.manager_at_creation=p_manager)
    and (p_person is null or r.primary_bidder_id=p_person or r.handler_id=p_person)
 ), grouped as (
  select case p_group when 'manager' then manager_at_creation::text when 'bidder' then primary_bidder_id::text when 'handler' then handler_id::text when 'profile' then profile_id::text else activity_date::text end as key,
    count(*) as total,
    count(*) filter(where source='bid' and stage<>'draft') as bids,
    count(*) filter(where source='invitation' and stage<>'draft') as invitations,
    count(*) filter(where source='direct_enquiry' and stage<>'draft') as direct_messages,
    count(*) filter(where stage='draft') as drafts,
    count(*) filter(where stage='responded') as replied,
    count(*) filter(where stage='offer') as offers,
    count(*) filter(where stage='won') as wins
  from visible group by 1
 ), totals as (
  select count(*) as total,
    count(*) filter(where source='bid' and stage<>'draft') as bids,
    count(*) filter(where source='invitation' and stage<>'draft') as invitations,
    count(*) filter(where source='direct_enquiry' and stage<>'draft') as direct_messages,
    count(*) filter(where stage='draft') as drafts,
    count(*) filter(where stage='responded') as replied,
    count(*) filter(where stage='offer') as offers,
    count(*) filter(where stage='won') as wins,
    count(*) filter(where occurred_on is null) as logged_date_fallback
  from visible
 ) select jsonb_build_object('totals',(select to_jsonb(t) from totals t),'rows',coalesce((select jsonb_agg(to_jsonb(g)) from (select * from grouped order by total desc,key nulls last limit 500) g),'[]'::jsonb),'truncated',(select count(*)>500 from grouped),
 'sourceOutcomes',coalesce((select jsonb_agg(to_jsonb(o)) from (select source,count(*) filter(where stage<>'draft') as activities,count(*) filter(where stage='offer') as offers,count(*) filter(where stage='won') as wins from visible group by source) o),'[]'::jsonb),
 'items',coalesce((select jsonb_agg(to_jsonb(i)) from (select * from visible order by activity_date desc,updated_at desc,id limit 100) i),'[]'::jsonb)) into result;
 return result;
end;
$$;
notify pgrst,'reload schema';
commit;
