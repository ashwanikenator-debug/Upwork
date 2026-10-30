-- Minimal source facts for the requested CRM import, not a copy of chat bodies.
create table if not exists public.bidding_import_coverage (
 profile_id uuid not null references public.upwork_profiles(id),
 period_start date not null,
 period_end date not null,
 fetched_at timestamptz not null default now(),
 proposals_complete boolean not null default false,
 invitations_complete boolean not null default false,
 direct_complete boolean not null default false,
 issues text[] not null default '{}',
 primary key(profile_id,period_start,period_end)
);
create table if not exists public.bidding_upwork_items (
 profile_id uuid not null references public.upwork_profiles(id),
 entity_key text not null,
 source text not null check(source in ('bid','invitation','direct_enquiry')),
 source_kind text not null check(source_kind in ('proposal','invitation','direct_message')),
 source_id text not null,
 job_id text,
 room_id text,
 title text,
 reference_url text,
 occurred_at timestamptz,
 date_basis text not null check(date_basis in ('proposal_created','invitation_received','conversation_started','unavailable')),
 upstream_status text,
 source_evidence text not null,
 source_verified boolean not null default false,
 fetched_at timestamptz not null default now(),
 primary key(profile_id,entity_key),
 check(reference_url is null or reference_url ~ '^https://(www\.)?upwork\.com/')
);
create index if not exists bidding_upwork_items_date on public.bidding_upwork_items(occurred_at,profile_id);
create or replace function public.preserve_bidding_import_origin()
returns trigger language plpgsql set search_path=public as $$
begin
 if old.source_verified and (new.source<>old.source or not new.source_verified) then
  raise exception 'A verified conversation source cannot be replaced by a later reply' using errcode='22023';
 end if;
 return new;
end;
$$;
drop trigger if exists preserve_bidding_import_origin on public.bidding_upwork_items;
create trigger preserve_bidding_import_origin before update on public.bidding_upwork_items for each row execute function public.preserve_bidding_import_origin();
create or replace function public.can_view_bidding_import(p_profile uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.app_users where id=auth.uid() and is_active) and (
  public.is_owner() or exists(select 1 from public.bidding_profile_assignments a where a.profile_id=p_profile and a.ends_at is null and public.can_manage_bidding_person(a.bidder_id))
  or exists(select 1 from public.bidding_profile_connections c where c.profile_id=p_profile and c.manager_id=auth.uid() and public.can_connect_bidding_profile())
 );
$$;
revoke all on function public.can_view_bidding_import(uuid) from public,anon;
grant execute on function public.can_view_bidding_import(uuid) to authenticated;
alter table public.bidding_upwork_items enable row level security;
alter table public.bidding_import_coverage enable row level security;
drop policy if exists bidding_import_items_read on public.bidding_upwork_items;
create policy bidding_import_items_read on public.bidding_upwork_items for select to authenticated using(public.can_view_bidding_import(profile_id));
drop policy if exists bidding_import_coverage_read on public.bidding_import_coverage;
create policy bidding_import_coverage_read on public.bidding_import_coverage for select to authenticated using(public.can_view_bidding_import(profile_id));
grant select on public.bidding_upwork_items,public.bidding_import_coverage to authenticated;
grant all on public.bidding_upwork_items,public.bidding_import_coverage to service_role;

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
  'coverage',coalesce((select jsonb_agg(to_jsonb(c)) from public.bidding_import_coverage c where period_start<=p_from and period_end>=p_to and (p_profile is null or profile_id=p_profile)),'[]'::jsonb),
  'items',coalesce((select jsonb_agg(to_jsonb(i)) from (select * from selected order by occurred_at desc,profile_id,entity_key limit 100 offset p_offset) i),'[]'::jsonb),
  'itemCount',(select count(*) from selected)
 ) into result;
 return result;
end;
$$;
revoke all on function public.bidding_upwork_report(date,date,uuid,integer) from public,anon;
grant execute on function public.bidding_upwork_report(date,date,uuid,integer) to authenticated;
notify pgrst,'reload schema';
