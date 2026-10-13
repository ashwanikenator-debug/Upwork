-- Disposable database only; run after rls_test.sql in the same session.
begin;
set role authenticated;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
do $$ begin
  perform public.set_profile_report_access(auth.uid(),true);
  raise exception 'FAIL manager self-granted report access';
exception when insufficient_privilege then raise notice 'PASS manager cannot grant report access'; end $$;
do $$ begin
  insert into public.profile_report_access(user_id) values(auth.uid());
  raise exception 'FAIL direct grant bypassed audit';
exception when insufficient_privilege then raise notice 'PASS direct grant denied by RLS'; end $$;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select public.set_profile_report_access('55555555-5555-5555-5555-555555555555',true);
select public.set_profile_report_access('55555555-5555-5555-5555-555555555555',true);
select pg_temp.check('grant is idempotent',(select count(*) from public.profile_report_access),1::bigint);
select pg_temp.check('one access audit event',(select count(*) from public.activity_log where action='profile_report.access_changed'),1::bigint);
set request.jwt.claim.sub='55555555-5555-5555-5555-555555555555';
select pg_temp.check('recipient can read own report grant',(select count(*) from public.profile_report_access),1::bigint);
select pg_temp.check('report grant does not grant profile chat access',public.can_read_all_conversations(),false);
select pg_temp.check('email outbox remains private',(select count(*) from public.report_email_outbox),0::bigint);
do $$ begin
  perform public.queue_zero_hours_alert('aaaaaaaa-0000-0000-0000-000000000001','report_test',current_date);
  raise exception 'FAIL browser published zero-hours alert';
exception when insufficient_privilege then raise notice 'PASS browser cannot publish report alerts'; end $$;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select public.set_profile_report_access('55555555-5555-5555-5555-555555555555',false);
set request.jwt.claim.sub='55555555-5555-5555-5555-555555555555';
select pg_temp.check('revocation is immediate',(select count(*) from public.profile_report_access),0::bigint);
reset role;
set request.jwt.claim.sub='';
set role anon;
select pg_temp.check('anonymous cannot see report grants',(select count(*) from public.profile_report_access),0::bigint);
reset role;

insert into public.up_contracts(contract_id,org_uid,title,status,contract_type,weekly_hours_limit,started_at,fetched_at)
values('report_test','org1','Zero-hours test','ACTIVE','HOURLY',20,now()-interval '1 year',now());
insert into public.up_rooms(room_id,org_uid,contract_id) values('report_room','org1','report_test');
insert into public.room_profiles(room_id,profile_id) values('report_room','aaaaaaaa-0000-0000-0000-000000000001');
insert into public.project_assignments(contract_id,assigned_to,manager_id) values('report_test','44444444-4444-4444-4444-444444444444','33333333-3333-3333-3333-333333333333');
insert into public.up_profile_weekly_hours_days(profile_id,work_date,week_start,is_complete,hours_worked,contract_hours,fetched_at)
select 'aaaaaaaa-0000-0000-0000-000000000001',w+d,w,true,0,'{"report_test":0}'::jsonb,now()
from (select date_trunc('week',now() at time zone 'Asia/Kolkata')::date-7 w) q cross join generate_series(0,6) d
on conflict(profile_id,work_date) do update set is_complete=true,contract_hours=excluded.contract_hours,fetched_at=now();
select public.queue_zero_hours_alert('aaaaaaaa-0000-0000-0000-000000000001','report_test',date_trunc('week',now() at time zone 'Asia/Kolkata')::date-7);
select public.queue_zero_hours_alert('aaaaaaaa-0000-0000-0000-000000000001','report_test',date_trunc('week',now() at time zone 'Asia/Kolkata')::date-7);
select pg_temp.check('owner receives exactly one zero alert',(select count(*) from public.portal_notifications where contract_id='report_test' and kind='no_hours' and user_id='11111111-1111-1111-1111-111111111111'),1::bigint);
select pg_temp.check('manager receives exactly one queued email',(select count(*) from public.report_email_outbox where contract_id='report_test' and user_id='33333333-3333-3333-3333-333333333333'),1::bigint);
select pg_temp.check('responsible lead is eligible for email',public.report_email_recipient('report_test','44444444-4444-4444-4444-444444444444'),true);
select pg_temp.check('unrelated member is not eligible for email',public.report_email_recipient('report_test','55555555-5555-5555-5555-555555555555'),false);
delete from public.portal_notifications where contract_id='report_test' and kind='no_hours';
delete from public.report_email_outbox where contract_id='report_test';
update public.up_profile_weekly_hours_days set is_complete=false,hours_worked=null where profile_id='aaaaaaaa-0000-0000-0000-000000000001';
select public.queue_zero_hours_alert('aaaaaaaa-0000-0000-0000-000000000001','report_test',date_trunc('week',now() at time zone 'Asia/Kolkata')::date-7);
select pg_temp.check('incomplete timesheets produce no alert',(select count(*) from public.report_email_outbox where contract_id='report_test'),0::bigint);
update public.up_profile_weekly_hours_days set is_complete=true,hours_worked=0 where profile_id='aaaaaaaa-0000-0000-0000-000000000001';
update public.up_contracts set weekly_charge_amount=50 where contract_id='report_test';
select public.queue_zero_hours_alert('aaaaaaaa-0000-0000-0000-000000000001','report_test',date_trunc('week',now() at time zone 'Asia/Kolkata')::date-7);
select pg_temp.check('weekly payment with zero time does not produce no-work alert',(select count(*) from public.report_email_outbox where contract_id='report_test'),0::bigint);
update public.up_contracts set status='PAUSED' where contract_id='report_test';
select public.queue_zero_hours_alert('aaaaaaaa-0000-0000-0000-000000000001','report_test',date_trunc('week',now() at time zone 'Asia/Kolkata')::date-7);
select pg_temp.check('paused contract produces no zero alert',(select count(*) from public.report_email_outbox where contract_id='report_test'),0::bigint);
rollback;
