begin;
alter table public.bidding_automations drop constraint if exists bidding_automations_key_check;
alter table public.bidding_automations add constraint bidding_automations_key_check
 check(key in ('rankings','profile_content','first_rankings','competitor_content','report_facts'));
alter table public.bidding_automation_runs add column if not exists finished_at timestamptz;
alter table public.bidding_automation_runs add column if not exists succeeded boolean;
alter table public.bidding_automation_runs add column if not exists summary jsonb;

insert into public.bidding_automations(key,cadence,local_time,next_run_at)
values('report_facts','daily','06:00',public.bidding_automation_next('daily',now(),'06:00',1))
on conflict(key) do nothing;

create or replace function public.save_bidding_automation(p_key text,p_enabled boolean,p_cadence text,p_time time,p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path=public as $$
declare prior public.bidding_automations;next_due timestamptz;chosen_day integer;begin
 if not public.is_owner() or not exists(select 1 from public.app_users where id=auth.uid() and is_active) then raise exception 'Owner access required' using errcode='42501';end if;
 if p_enabled is null or p_time is null or p_expected_revision is null then raise exception 'Complete the schedule settings' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtext('bidding-automation-settings'));
 select * into prior from public.bidding_automations where key=p_key for update;
 if not found then raise exception 'Unknown task' using errcode='22023';end if;
 if prior.revision<>p_expected_revision then raise exception 'Settings changed in another window. Refresh before saving.' using errcode='40001';end if;
 if (p_key='first_rankings' and p_cadence is distinct from 'event') or (p_key<>'first_rankings' and (p_cadence is null or p_cadence not in ('daily','2_days','3_days','weekly','15_days','monthly'))) then raise exception 'Choose a supported frequency' using errcode='22023';end if;
 chosen_day:=case when p_cadence<>prior.cadence then extract(day from now() at time zone 'Asia/Kolkata')::integer else prior.anchor_day end;
 next_due:=prior.next_run_at;
 if p_key in ('rankings','profile_content','report_facts') and (p_cadence<>prior.cadence or p_time<>prior.local_time or (p_enabled and not prior.enabled) or next_due is null) then
  next_due:=public.bidding_automation_next(p_cadence,now(),p_time,chosen_day);
 end if;
 update public.bidding_automations set enabled=p_enabled,cadence=p_cadence,local_time=p_time,anchor_day=chosen_day,next_run_at=next_due,
 revision=revision+1,updated_at=now(),updated_by=auth.uid() where key=p_key;
 insert into public.activity_log(actor_id,action,target_type,target_id,payload,succeeded)
 values(auth.uid(),'bidding.automation_saved','bidding_automation',p_key,jsonb_build_object('before',to_jsonb(prior),'enabled',p_enabled,'cadence',p_cadence,'localTime',p_time,'nextRun',next_due),true);
 return jsonb_build_object('ok',true,'nextRun',case when p_enabled then next_due else null end);
end $$;

create or replace function public.bidding_automation_dashboard() returns jsonb
language plpgsql security definer set search_path=public as $$
begin
 if not public.is_owner() or not exists(select 1 from public.app_users where id=auth.uid() and is_active) then raise exception 'Owner access required' using errcode='42501';end if;
 return jsonb_build_object('tasks',(select jsonb_agg(to_jsonb(a)||jsonb_build_object(
  'queued',coalesce(q.queued,0),'running',coalesce(q.running,0),'partial',coalesce(q.partial,0),'failed',case when a.key='report_facts' then (select count(*) from public.bidding_automation_runs where automation_key=a.key and succeeded=false) else coalesce(q.failed,0) end,
  'last_started_at',case when a.key='report_facts' then (select max(queued_at) from public.bidding_automation_runs where automation_key=a.key) else q.last_started end,'last_finished_at',case when a.key='report_facts' then (select max(finished_at) from public.bidding_automation_runs where automation_key=a.key) else q.last_finished end,'retry_at',q.retry_at) order by a.key)
 from public.bidding_automations a left join lateral(select count(*) filter(where j.status='queued') as queued,count(*) filter(where j.status='running') as running,
 count(*) filter(where j.status='partial') as partial,count(*) filter(where j.status='failed') as failed,max(j.started_at) as last_started,max(j.finished_at) as last_finished,
 min(j.retry_at) filter(where j.status='queued' and j.retry_at>now()) as retry_at from public.bidding_visibility_jobs j where j.automation_key=a.key) q on true),
 'runs',coalesce((select jsonb_agg(to_jsonb(history)) from (select r.id,r.automation_key,r.due_at,r.queued_at,
 case when r.automation_key='report_facts' then 1 else count(j.id) end as total,
 case when r.automation_key='report_facts' then case when r.finished_at is null then 1 else 0 end else count(j.id) filter(where j.status in ('queued','running')) end as pending,
 case when r.automation_key='report_facts' then case when r.succeeded then 1 else 0 end else count(j.id) filter(where j.status='complete') end as complete,
 case when r.automation_key='report_facts' then case when r.succeeded=false then 1 else 0 end else count(j.id) filter(where j.status in ('partial','failed')) end as incomplete from public.bidding_automation_runs r left join public.bidding_visibility_jobs j on j.automation_run_id=r.id
 group by r.id order by r.queued_at desc limit 10) history),'[]'::jsonb));
end $$;

-- Offline daily query. Source observations still persist when inbox sync fetches
-- them; this checkpoint adds no API calls and never invents missing coverage.
create or replace function public.run_due_bidding_report() returns integer
language plpgsql security definer set search_path=public as $$
declare task public.bidding_automations;cycle uuid;result jsonb;ok boolean:=true;
begin
 if current_setting('role',true) is distinct from 'service_role' and not (coalesce(current_setting('role',true),'none') in ('none','') and session_user='postgres') then raise exception 'Server only' using errcode='42501';end if;
 if not pg_try_advisory_xact_lock(hashtext('bidding-automation-settings')) then return 0;end if;
 select * into task from public.bidding_automations
 where key='report_facts' and enabled and next_run_at<=now() for update;
 if not found then return 0;end if;
 insert into public.bidding_automation_runs(automation_key,due_at) values(task.key,task.next_run_at)
 on conflict do nothing returning id into cycle;
 if cycle is null then
  update public.bidding_automations set next_run_at=public.bidding_automation_next(task.cadence,now(),task.local_time,task.anchor_day) where key=task.key;
  return 0;
 end if;
 begin
  result:=public.refresh_bidding_saved_facts();
 exception when others then
  ok:=false;result:=jsonb_build_object('error','Saved-data update unavailable; existing records retained.');
 end;
 update public.bidding_automation_runs set finished_at=now(),succeeded=ok,summary=result where id=cycle;
 update public.bidding_automations set last_queued_at=now(),
  next_run_at=case when ok then public.bidding_automation_next(task.cadence,now(),task.local_time,task.anchor_day) else now()+interval '15 minutes' end,
  last_note=case when ok then format('Saved-data update complete: %s proposal and %s project observations added or updated. Existing records retained.',result->>'proposals',result->>'contracts')
   else 'Saved-data update failed; existing records retained. Automatic retry in 15 minutes.' end
 where key=task.key;
 insert into public.activity_log(action,target_type,target_id,payload,succeeded)
 values('bidding.saved_report_update','bidding_automation',task.key,result,ok);
 return 1;
end $$;
revoke all on function public.run_due_bidding_report() from public,anon,authenticated;
grant execute on function public.run_due_bidding_report() to service_role;
notify pgrst,'reload schema';
commit;
