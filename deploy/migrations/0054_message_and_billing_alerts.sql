begin;
alter table public.up_messages add column if not exists mention_targets jsonb not null default '[]';
-- Do not infer that tracked work is required from an omitted weekly-payment fee.
create or replace function public.hour_alert_allowed(p_contract text) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.up_contracts where contract_id=p_contract
  and upper(status)='ACTIVE' and upper(coalesce(contract_type,'')) like '%HOURLY%'
  and weekly_hours_limit>0 and coalesce(weekly_charge_amount,0)<=0
  and upper(coalesce(contract_kind,'')) not like '%WEEKLY%');
$$;
create or replace function public.guard_hour_notification() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if new.kind='no_hours' and not public.hour_alert_allowed(new.contract_id) then return null; end if;
 return new;
end $$;
drop trigger if exists guard_hour_notification on public.portal_notifications;
create trigger guard_hour_notification before insert on public.portal_notifications for each row execute function public.guard_hour_notification();
create or replace function public.guard_hour_email() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if not public.hour_alert_allowed(new.contract_id) then return null; end if;
 return new;
end $$;
drop trigger if exists guard_hour_email on public.report_email_outbox;
create trigger guard_hour_email before insert on public.report_email_outbox for each row execute function public.guard_hour_email();
-- Preserve the historical record, but visibly withdraw the false warning.
update public.portal_notifications n set title='Alert withdrawn · tracked hours not required',
 body='The earlier no-hours warning was withdrawn: this contract has weekly payment or no positive hourly allowance. No contract was closed.',
 action_required=false,read_at=coalesce(read_at,now())
where kind='no_hours' and exists(select 1 from public.up_contracts c where c.contract_id=n.contract_id
 and (c.weekly_hours_limit=0 or c.weekly_charge_amount>0 or upper(coalesce(c.contract_kind,'')) like '%WEEKLY%'));
update public.report_email_outbox e set status='cancelled' where status='pending' and not public.hour_alert_allowed(e.contract_id);

alter table public.portal_notifications add column if not exists room_id text;
alter table public.portal_notifications drop constraint if exists portal_notifications_kind_check;
alter table public.portal_notifications add constraint portal_notifications_kind_check check(kind in
 ('activated','review_required','plan_confirmed','project_paused','project_assigned','project_removed','project_review','project_plan','team_reporting','no_hours','client_message','milestone_due','milestone_overdue'));
create table if not exists public.message_alert_settings(id boolean primary key default true check(id), enabled_at timestamptz not null default now());
insert into public.message_alert_settings(id) values(true) on conflict do nothing;
alter table public.message_alert_settings enable row level security;
revoke all on public.message_alert_settings from public,anon,authenticated;
grant all on public.message_alert_settings to service_role;

create or replace function public.notification_room_access(p_room text,p_user uuid) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.app_users u where u.id=p_user and u.is_active and (
  u.role in ('owner','manager') or public.room_team_lead(p_room)=p_user or public.is_chat_observer(p_room,p_user)
  or exists(select 1 from public.assignments a where a.target_type='room' and a.target_id=p_room and a.assigned_to=p_user)
  or exists(select 1 from public.room_grants g where g.room_id=p_room and g.user_id=p_user)
  or exists(select 1 from public.profile_grants g join public.room_profiles r using(profile_id) where r.room_id=p_room and g.user_id=p_user)
  or (u.role='bidder' and not exists(select 1 from public.assignments a where a.target_type='room' and a.target_id=p_room))));
$$;
create or replace function public.notify_client_message() returns trigger
language plpgsql security definer set search_path=public as $$
declare client text; profiles text; recipient record;
begin
 if new.is_system is true or new.direction is distinct from 'inbound' or new.direction_source is distinct from 'upwork_sender'
   or new.sent_at is null or new.sent_at>(now()+interval '5 minutes')
   or new.sent_at<(select enabled_at from public.message_alert_settings where id=true) then return new; end if;
 select room_name into client from public.up_rooms where room_id=new.room_id;
 select string_agg(distinct p.label,', ' order by p.label) into profiles from public.room_profiles rp
  join public.upwork_profiles p on p.id=rp.profile_id and p.revoked_at is null where rp.room_id=new.room_id;
 for recipient in select id from public.app_users where public.notification_room_access(new.room_id,id) loop
  insert into public.portal_notifications(user_id,room_id,kind,event_key,title,body,href)
  values(recipient.id,new.room_id,'client_message','client-message:'||new.room_id||':'||new.story_id,
   'New client message',coalesce(client,'Client')||' · '||coalesce(profiles,'Connected profile'),'/inbox/'||new.room_id)
  on conflict do nothing;
 end loop;
 return new;
end $$;
drop trigger if exists notify_client_message on public.up_messages;
create trigger notify_client_message after insert or update of direction,direction_source on public.up_messages
 for each row execute function public.notify_client_message();

create table if not exists public.milestone_email_outbox (
 id uuid primary key default gen_random_uuid(),notification_id uuid not null unique references public.portal_notifications(id) on delete cascade,
 user_id uuid not null references public.app_users(id) on delete cascade,contract_id text not null,milestone_id text not null,due_at text not null,
 kind text not null check(kind in ('milestone_due','milestone_overdue')),
 status text not null default 'pending' check(status in ('pending','sending','sent','error','cancelled')),
 created_at timestamptz not null default now(),sent_at timestamptz);
alter table public.milestone_email_outbox enable row level security;
revoke all on public.milestone_email_outbox from public,anon,authenticated;
grant all on public.milestone_email_outbox to service_role;
create or replace function public.milestone_notice_recipient(p_contract text,p_user uuid,p_overdue boolean) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.app_users u where u.id=p_user and u.is_active and (
  u.id=public.notification_lead(p_contract) or u.id=public.execution_worker(p_contract)
  or (p_overdue and (u.role='owner' or (u.role='manager' and (
   u.id in(select manager_id from public.project_assignments where contract_id=p_contract)
   or u.id in(select manager_id from public.team_workload_settings where user_id=public.notification_lead(p_contract))))))));
$$;
create or replace function public.queue_milestone_notice(p_contract text,p_milestone text,p_due text,p_kind text,p_title text,p_body text)
returns void language plpgsql security invoker set search_path=public as $$
declare recipient record; notification uuid;
begin
 if current_user not in ('postgres','service_role') then raise exception 'Server only' using errcode='42501'; end if;
 if p_kind not in ('milestone_due','milestone_overdue') then raise exception 'Invalid milestone alert'; end if;
 if not exists(select 1 from public.up_contracts c join public.up_billing_details d using(contract_id)
  where c.contract_id=p_contract and upper(c.status)='ACTIVE' and c.fetched_at>now()-interval '24 hours'
   and d.fetched_at>now()-interval '24 hours' and exists(select 1 from jsonb_array_elements(d.milestones) m
    where m->>'milestoneId'=p_milestone and m->>'dueAt'=p_due)) then return; end if;
 for recipient in select id from public.app_users where public.milestone_notice_recipient(p_contract,id,p_kind='milestone_overdue') loop
  insert into public.portal_notifications(user_id,contract_id,kind,event_key,title,body,href)
   values(recipient.id,p_contract,p_kind,p_kind||':'||p_contract||':'||p_milestone||':'||p_due,p_title,p_body,
    '/billing/weekly?client='||p_contract||'#detail') on conflict do nothing returning id into notification;
  if notification is not null then
   insert into public.milestone_email_outbox(notification_id,user_id,contract_id,milestone_id,due_at,kind)
    values(notification,recipient.id,p_contract,p_milestone,p_due,p_kind) on conflict do nothing;
  end if;
 end loop;
end $$;
revoke all on function public.queue_milestone_notice(text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.queue_milestone_notice(text,text,text,text,text,text) to service_role;
commit;
