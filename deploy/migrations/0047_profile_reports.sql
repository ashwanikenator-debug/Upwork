begin;
create table if not exists public.profile_report_access (
  user_id uuid primary key references public.app_users(id) on delete cascade,
  granted_by uuid references public.app_users(id) on delete set null,
  granted_at timestamptz not null default now()
);
alter table public.profile_report_access enable row level security;
grant select on public.profile_report_access to authenticated;
grant all on public.profile_report_access to service_role;
drop policy if exists report_access_read on public.profile_report_access;
create policy report_access_read on public.profile_report_access for select to authenticated
using (exists(select 1 from public.app_users u where u.id=auth.uid() and u.is_active and (u.id=user_id or u.role='owner')));

create or replace function public.set_profile_report_access(p_user_id uuid,p_enabled boolean)
returns void language plpgsql security definer set search_path=public as $$
declare actor uuid:=auth.uid(); prior boolean;
begin
  if not exists(select 1 from public.app_users where id=actor and is_active and role='owner') then
    raise exception 'Only an active owner can manage report access' using errcode='42501';
  end if;
  perform 1 from public.app_users where id=p_user_id and is_active and role<>'owner' for update;
  if not found then raise exception 'Choose an active non-owner member'; end if;
  select exists(select 1 from public.profile_report_access where user_id=p_user_id) into prior;
  if prior=p_enabled then return; end if;
  if p_enabled then
    insert into public.profile_report_access(user_id,granted_by) values(p_user_id,actor);
  else delete from public.profile_report_access where user_id=p_user_id;
  end if;
  insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
    values(actor,'profile_report.access_changed','member',p_user_id::text,jsonb_build_object('enabled',p_enabled,'scope','all_profiles_read_only'),true);
end $$;
revoke all on function public.set_profile_report_access(uuid,boolean) from public,anon;
grant execute on function public.set_profile_report_access(uuid,boolean) to authenticated;

-- Stored in the same TTL-limited day row, atomically with completeness markers.
alter table public.up_profile_weekly_hours_days add column if not exists contract_hours jsonb;

create table if not exists public.report_email_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users(id) on delete cascade,
  contract_id text not null, week_start date not null,
  status text not null default 'pending' check(status in ('pending','sending','sent','error','cancelled')),
  created_at timestamptz not null default now(), sent_at timestamptz,
  unique(user_id,contract_id,week_start)
);
alter table public.report_email_outbox enable row level security;
grant all on public.report_email_outbox to service_role;
-- No authenticated policies: even broad legacy grants cannot expose the queue.

alter table public.portal_notifications drop constraint if exists portal_notifications_kind_check;
alter table public.portal_notifications add constraint portal_notifications_kind_check check(kind in
('activated','review_required','plan_confirmed','project_paused','project_assigned','project_removed','project_review','project_plan','team_reporting','no_hours'));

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

-- Recheck current responsibility immediately before sending, even if the queue is old.
create or replace function public.report_email_recipient(p_contract text,p_user uuid)
returns boolean language plpgsql security invoker set search_path=public as $$
declare lead uuid; worker uuid; manager uuid;
begin
  if current_user not in ('postgres','service_role') then raise exception 'Server only' using errcode='42501'; end if;
  lead:=public.notification_lead(p_contract); worker:=public.execution_worker(p_contract);
  select manager_id into manager from public.project_assignments where contract_id=p_contract;
  return exists(select 1 from public.app_users u where u.id=p_user and u.is_active and
    (u.role='owner' or (u.role='team_lead' and u.id=lead) or (u.role='manager' and
      (u.id=manager or u.id=worker or u.id in(select s.manager_id from public.team_workload_settings s where s.user_id=lead)))));
end $$;
revoke all on function public.report_email_recipient(text,uuid) from public,anon,authenticated;
grant execute on function public.report_email_recipient(text,uuid) to service_role;

-- Zero-hours is a review notice, acknowledged by reading it. Execution alerts
-- retain their existing confirmation-based completion rule.
create or replace function public.notification_needs_action(n public.portal_notifications) returns boolean
language sql stable security invoker set search_path=public as $$
  select case when n.kind='no_hours' then n.action_required and n.read_at is null else
    (n.action_required or n.kind in ('activated','review_required')) and exists(
    select 1 from public.project_execution e join public.up_contracts c on c.contract_id=e.contract_id
    join public.app_users viewer on viewer.id=n.user_id and viewer.is_active
    where e.contract_id=n.contract_id and upper(c.status)='ACTIVE' and e.last_status='ACTIVE'
      and (n.user_id=public.notification_lead(e.contract_id) or
        (public.notification_lead(e.contract_id) is null and viewer.role in ('owner','manager')))
      and not coalesce(e.confirmed_version=e.activation_version and e.confirmed_by=public.notification_lead(e.contract_id)
        and e.worker_id=public.execution_worker(e.contract_id)
        and exists(select 1 from public.app_users w where w.id=e.worker_id and w.is_active and w.role='team_member'),false)
      and (n.activation_version is null or n.activation_version=e.activation_version)
  ) end;
$$;
commit;
