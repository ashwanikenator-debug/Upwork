begin;
create table if not exists public.billing_report_access (
  user_id uuid primary key references public.app_users(id) on delete cascade,
  granted_by uuid references public.app_users(id) on delete set null,
  granted_at timestamptz not null default now()
);
alter table public.billing_report_access enable row level security;
grant select on public.billing_report_access to authenticated;
grant all on public.billing_report_access to service_role;

create or replace function public.billing_team_member(p_manager uuid,p_member uuid) returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.team_workload_settings s join public.app_users u on u.id=s.user_id and u.is_active
    where s.user_id=p_member and ((u.role='team_lead' and s.manager_id=p_manager) or
      (u.role='team_member' and exists(select 1 from public.team_workload_settings t join public.app_users l on l.id=t.user_id and l.is_active and l.role='team_lead'
        where t.user_id=s.lead_id and t.manager_id=p_manager))));
$$;
revoke all on function public.billing_team_member(uuid,uuid) from public,anon,authenticated;

create or replace function public.can_read_billing() returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.app_users u where u.id=auth.uid() and u.is_active and
    (u.role in ('owner','manager') or exists(select 1 from public.billing_report_access a
      join public.app_users g on g.id=a.granted_by and g.is_active
      where a.user_id=u.id and u.role in ('team_lead','team_member') and
        (g.role='owner' or (g.role='manager' and public.billing_team_member(g.id,u.id))))));
$$;
revoke all on function public.can_read_billing() from public,anon;
grant execute on function public.can_read_billing() to authenticated;

drop policy if exists billing_access_read on public.billing_report_access;
create policy billing_access_read on public.billing_report_access for select to authenticated using (
  exists(select 1 from public.app_users u where u.id=auth.uid() and u.is_active and (u.id=user_id or u.role in ('owner','manager')))
);
create or replace function public.set_billing_report_access(p_user uuid,p_enabled boolean) returns void
language plpgsql security definer set search_path=public as $$
declare actor uuid:=auth.uid(); actor_role text; prior public.billing_report_access%rowtype;
begin
  select role::text into actor_role from public.app_users where id=actor and is_active;
  if actor_role is null or actor_role not in ('owner','manager') then raise exception 'Only owners and managers manage billing access' using errcode='42501'; end if;
  perform 1 from public.app_users where id=p_user and is_active and role in ('team_lead','team_member') for update;
  if not found then raise exception 'Choose an active team lead or team member'; end if;
  select * into prior from public.billing_report_access where user_id=p_user;
  if actor_role='manager' and not public.billing_team_member(actor,p_user) and not (p_enabled=false and prior.granted_by=actor) then
    raise exception 'Choose someone in your reporting team' using errcode='42501'; end if;
  if p_enabled is null then raise exception 'Choose grant or revoke'; end if;
  if p_enabled then
    insert into public.billing_report_access(user_id,granted_by) values(p_user,actor)
    on conflict(user_id) do update set granted_by=actor,granted_at=now();
  else delete from public.billing_report_access where user_id=p_user; end if;
  insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
    values(actor,'billing.access_changed','member',p_user::text,jsonb_build_object('enabled',p_enabled,'scope','all_profiles_billing_only'),true);
end $$;
revoke all on function public.set_billing_report_access(uuid,boolean) from public,anon;
grant execute on function public.set_billing_report_access(uuid,boolean) to authenticated;
-- Portal-requested report windows. Actual time rows remain in the existing 24h cache.
create table if not exists public.up_billing_total_jobs (
  contract_id text primary key, profile_id uuid not null references public.upwork_profiles(id) on delete cascade,
  pending jsonb not null, total numeric not null default 0,
  status text not null default 'pending' check(status in ('pending','complete','error')),
  requested_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
alter table public.up_billing_total_jobs enable row level security;
grant all on public.up_billing_total_jobs to service_role;
create table if not exists public.up_billing_details (
  contract_id text primary key, total_hours numeric, hours_complete boolean not null default false,
  milestones jsonb, fetched_at timestamptz not null default now()
);
alter table public.up_billing_details enable row level security;
grant all on public.up_billing_details to service_role;
create table if not exists public.report_week_requests (
  week_start date primary key check (extract(isodow from week_start)=1),
  requested_at timestamptz not null default now()
);
-- Minimal observed-change audit, not a raw contract or response archive.
create table if not exists public.contract_limit_observations (
  id bigserial primary key, contract_id text not null,
  old_limit numeric, new_limit numeric not null check(new_limit>=0),
  observed_at timestamptz not null default now(), baseline boolean not null default false
);
create index if not exists contract_limit_observations_contract_idx on public.contract_limit_observations(contract_id,id desc);
create table if not exists public.project_hour_recommendations (
  id bigserial primary key, contract_id text not null, week_start date not null,
  hours numeric(8,2) not null check(hours between 0 and 168),
  reason text not null check(length(trim(reason)) between 1 and 2000),
  author_id uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  check(extract(isodow from week_start)=1)
);
create index if not exists project_hour_recommendations_contract_idx on public.project_hour_recommendations(contract_id,week_start,id desc);

alter table public.report_week_requests enable row level security;
alter table public.contract_limit_observations enable row level security;
alter table public.project_hour_recommendations enable row level security;
grant all on public.report_week_requests,public.contract_limit_observations,public.project_hour_recommendations to service_role;
grant usage,select on sequence public.contract_limit_observations_id_seq,public.project_hour_recommendations_id_seq to service_role;
grant select on public.contract_limit_observations,public.project_hour_recommendations to authenticated;
drop policy if exists report_limits_read on public.contract_limit_observations;
create policy report_limits_read on public.contract_limit_observations for select to authenticated using (
  public.can_read_billing()
);
drop policy if exists report_recommendations_read on public.project_hour_recommendations;
create policy report_recommendations_read on public.project_hour_recommendations for select to authenticated using (
  exists(select 1 from public.app_users u where u.id=auth.uid() and u.is_active and
    (public.can_read_billing()
      or (u.role='team_lead' and u.id=author_id)))
);

create or replace function public.observe_contract_limit() returns trigger
language plpgsql security definer set search_path=public as $$
declare last_row public.contract_limit_observations%rowtype;
begin
  if new.weekly_hours_limit is null or new.weekly_hours_limit<0 then return new; end if;
  select * into last_row from public.contract_limit_observations where contract_id=new.contract_id order by id desc limit 1;
  if not found then
    insert into public.contract_limit_observations(contract_id,new_limit,observed_at,baseline)
      values(new.contract_id,new.weekly_hours_limit,new.fetched_at,true);
  elsif last_row.new_limit is distinct from new.weekly_hours_limit then
    insert into public.contract_limit_observations(contract_id,old_limit,new_limit,observed_at)
      values(new.contract_id,last_row.new_limit,new.weekly_hours_limit,new.fetched_at);
  end if;
  return new;
end $$;
drop trigger if exists observe_contract_limit on public.up_contracts;
create trigger observe_contract_limit after insert or update on public.up_contracts for each row execute function public.observe_contract_limit();
revoke all on function public.observe_contract_limit() from public,anon,authenticated;

insert into public.contract_limit_observations(contract_id,new_limit,observed_at,baseline)
select c.contract_id,c.weekly_hours_limit,now(),true from public.up_contracts c
where c.weekly_hours_limit>=0 and c.fetched_at>now()-interval '24 hours'
  and not exists(select 1 from public.contract_limit_observations h where h.contract_id=c.contract_id);

create or replace function public.recommend_project_hours(p_contract text,p_week date,p_hours numeric,p_reason text)
returns void language plpgsql security definer set search_path=public as $$
declare actor uuid:=auth.uid(); prior public.project_hour_recommendations%rowtype;
begin
  if not exists(select 1 from public.app_users where id=actor and is_active and role='team_lead')
    or actor is distinct from public.notification_lead(p_contract) then
    raise exception 'Only the responsible active team lead can recommend hours' using errcode='42501';
  end if;
  if p_week is null or p_week<>date_trunc('week',now() at time zone 'UTC')::date
    or p_hours is null or p_hours<0 or p_hours>168 or p_hours::text='NaN'
    or p_reason is null or length(trim(p_reason)) not between 1 and 2000 then raise exception 'Enter this week, 0–168 hours and a reason'; end if;
  perform 1 from public.up_contracts where contract_id=p_contract and upper(status)='ACTIVE'
    and upper(coalesce(contract_type,'')) like '%HOURLY%' and fetched_at>now()-interval '24 hours' for update;
  if not found then raise exception 'Choose a synced active hourly contract'; end if;
  select * into prior from public.project_hour_recommendations where contract_id=p_contract and week_start=p_week order by id desc limit 1;
  if prior.author_id=actor and prior.hours=p_hours and prior.reason=trim(p_reason) then return; end if;
  insert into public.project_hour_recommendations(contract_id,week_start,hours,reason,author_id)
    values(p_contract,p_week,p_hours,trim(p_reason),actor);
  insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
    values(actor,'project.hours_recommended','contract',p_contract,
      jsonb_build_object('week',p_week,'previous_hours',prior.hours,'hours',p_hours,'reason',trim(p_reason),'changes_upwork_limit',false),true);
end $$;
revoke all on function public.recommend_project_hours(text,date,numeric,text) from public,anon;
grant execute on function public.recommend_project_hours(text,date,numeric,text) to authenticated;
create or replace function public.queue_zero_hours_alert(p_profile uuid,p_contract text,p_week date)
returns void language plpgsql security invoker set search_path=public as $$
declare c public.up_contracts%rowtype; recipient record; lead uuid; manager uuid; worker uuid;
  heading text:='Active contract · no hours logged'; detail text;
begin
  if current_user not in ('postgres','service_role') then raise exception 'Server only' using errcode='42501'; end if;
  if p_week<>(date_trunc('week',now() at time zone 'Asia/Kolkata')::date-7) then return; end if;
  select * into c from public.up_contracts where contract_id=p_contract and upper(status)='ACTIVE'
    and upper(coalesce(contract_type,'')) like '%HOURLY%' and fetched_at>now()-interval '24 hours'
    and coalesce(weekly_charge_amount,0)<=0 and upper(coalesce(contract_kind,'')) not like '%WEEKLY%'
    and started_at < (p_week::timestamp at time zone 'Asia/Kolkata');
  if not found then return; end if;
  -- Never call absence of a row zero. Seven fresh, complete, explicitly attributed days are required.
  if not exists(select 1 from public.up_profile_weekly_hours_days d
    where d.profile_id=p_profile and d.week_start=p_week and d.work_date between p_week and p_week+6 and d.is_complete
      and d.fetched_at>now()-interval '24 hours' and jsonb_typeof(d.contract_hours->p_contract)='number'
    having count(distinct d.work_date)=7 and sum((d.contract_hours->>p_contract)::numeric)=0) then return; end if;
  if not exists(select 1 from public.upwork_profiles p where p.id=p_profile and p.revoked_at is null and p.org_uid=c.org_uid) then return; end if;
  -- A shared account is not proof of profile attribution. Reject ambiguous links.
  if exists(select 1 from public.room_profiles rp join public.up_rooms r on r.room_id=rp.room_id
    join public.upwork_profiles p on p.id=rp.profile_id and p.revoked_at is null
    where r.contract_id=p_contract and rp.profile_id<>p_profile) then return; end if;
  if not exists(select 1 from public.room_profiles rp join public.up_rooms r on r.room_id=rp.room_id
    where r.contract_id=p_contract and rp.profile_id=p_profile)
    and (select count(*) from public.upwork_profiles p where p.revoked_at is null and p.org_uid=c.org_uid)<>1 then return; end if;
  lead:=public.notification_lead(p_contract); worker:=public.execution_worker(p_contract);
  select manager_id into manager from public.project_assignments where contract_id=p_contract;
  detail:=coalesce(c.client_name,c.title,p_contract)||' · 0 hours recorded for the completed week beginning '||p_week||'. Review with the team. No contract has been closed automatically.';
  for recipient in select distinct u.id from public.app_users u where u.is_active and
    (u.role='owner' or (u.role='team_lead' and u.id=lead) or (u.role='manager' and
      (u.id=manager or u.id=worker or u.id in(select s.manager_id from public.team_workload_settings s where s.user_id=lead))))
  loop
    insert into public.portal_notifications(user_id,contract_id,kind,event_key,title,body,href,action_required)
      values(recipient.id,p_contract,'no_hours','zero-hours:'||p_week||':'||p_contract,heading,detail,
        '/workload?project='||p_contract||'#projects',true) on conflict do nothing;
    insert into public.report_email_outbox(user_id,contract_id,week_start) values(recipient.id,p_contract,p_week) on conflict do nothing;
  end loop;
end $$;
revoke all on function public.queue_zero_hours_alert(uuid,text,date) from public,anon,authenticated;
grant execute on function public.queue_zero_hours_alert(uuid,text,date) to service_role;
create or replace function public.expire_upwork_mirror(p_max_age interval default '24 hours')
returns table (table_name text, deleted bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  cutoff timestamptz := now() - p_max_age;
  n bigint;
begin
  delete from public.up_billing_details where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_billing_details'; deleted := n; return next;
  delete from public.up_billing_total_jobs where requested_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_billing_total_jobs'; deleted := n; return next;

  delete from public.up_messages where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_messages'; deleted := n; return next;

  delete from public.up_rooms where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_rooms'; deleted := n; return next;

  delete from public.up_jobs where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_jobs'; deleted := n; return next;

  delete from public.up_proposals where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_proposals'; deleted := n; return next;

  delete from public.up_milestones where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_milestones'; deleted := n; return next;

  delete from public.up_contracts where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_contracts'; deleted := n; return next;

  delete from public.up_profile_weekly_hours_days where fetched_at < cutoff;
  get diagnostics n = row_count;
  table_name := 'up_profile_weekly_hours_days'; deleted := n; return next;
end;
$$;
commit;
