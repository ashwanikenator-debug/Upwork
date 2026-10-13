begin;
insert into auth.users(id,email) values('95000000-0000-0000-0000-000000000001','unrelated-notice-lead@test.example');
update public.app_users set role='team_lead' where id='95000000-0000-0000-0000-000000000001';
insert into public.up_rooms(room_id,org_uid,room_name) values('notice_room','org1','Test client');
insert into public.room_profiles(room_id,profile_id) values('notice_room','aaaaaaaa-0000-0000-0000-000000000001');
insert into public.assignments(target_type,target_id,assigned_to,assigned_by) values('room','notice_room','55555555-5555-5555-5555-555555555555','11111111-1111-1111-1111-111111111111');
insert into public.up_messages(story_id,room_id,direction,direction_source,sent_at,is_system)
 values('notice-client','notice_room','inbound','upwork_sender',now(),false);
select pg_temp.check('verified new client message notifies owner',(select count(*) from public.portal_notifications where event_key='client-message:notice_room:notice-client' and user_id='11111111-1111-1111-1111-111111111111'),1::bigint);
select pg_temp.check('verified new client message notifies assigned member',(select count(*) from public.portal_notifications where event_key='client-message:notice_room:notice-client' and user_id='55555555-5555-5555-5555-555555555555'),1::bigint);
select pg_temp.check('responsible lead receives chat alert',(select count(*) from public.portal_notifications where event_key='client-message:notice_room:notice-client' and user_id='44444444-4444-4444-4444-444444444444'),1::bigint);
select pg_temp.check('unrelated lead gets no chat alert',(select count(*) from public.portal_notifications where event_key='client-message:notice_room:notice-client' and user_id='95000000-0000-0000-0000-000000000001'),0::bigint);
update public.up_messages set direction_source='upwork_sender' where story_id='notice-client';
select pg_temp.check('resync does not duplicate client alert',(select count(*) from public.portal_notifications where event_key='client-message:notice_room:notice-client' and user_id='11111111-1111-1111-1111-111111111111'),1::bigint);
insert into public.up_messages(story_id,room_id,direction,direction_source,sent_at,is_system) values
 ('notice-team','notice_room','outbound','upwork_sender',now(),false),
 ('notice-guess','notice_room','inbound','alternation',now(),false),
 ('notice-null','notice_room','inbound',null,now(),false),
 ('notice-old','notice_room','inbound','upwork_sender',now()-interval '1 year',false),
 ('notice-system','notice_room','inbound','upwork_sender',now(),true);
select pg_temp.check('team, guessed, unknown, historic and system messages do not alert',(select count(*) from public.portal_notifications where room_id='notice_room' and event_key<>'client-message:notice_room:notice-client'),0::bigint);
insert into public.up_contracts(contract_id,org_uid,status,contract_type,weekly_hours_limit,weekly_charge_amount)
 values('salary-notice-test','org1','ACTIVE','HOURLY',0,null);
insert into public.portal_notifications(user_id,contract_id,kind,event_key) values('11111111-1111-1111-1111-111111111111','salary-notice-test','no_hours','salary-bad');
insert into public.report_email_outbox(user_id,contract_id,week_start) values('11111111-1111-1111-1111-111111111111','salary-notice-test',current_date);
select pg_temp.check('missing salary and zero allowance cannot create no-hours alerts',(select count(*) from public.portal_notifications where event_key='salary-bad'),0::bigint);
select pg_temp.check('missing salary and zero allowance cannot queue no-hours email',(select count(*) from public.report_email_outbox where contract_id='salary-notice-test'),0::bigint);
update public.up_contracts set weekly_hours_limit=20,weekly_charge_amount=100 where contract_id='salary-notice-test';
select pg_temp.check('hybrid weekly pay is excluded too',public.hour_alert_allowed('salary-notice-test'),false);

insert into public.up_contracts(contract_id,org_uid,status,contract_type) values('milestone-notice-test','org1','ACTIVE','FIXED');
insert into public.project_assignments(contract_id,assigned_to,manager_id) values('milestone-notice-test','44444444-4444-4444-4444-444444444444','33333333-3333-3333-3333-333333333333');
insert into public.up_billing_details(contract_id,milestones,fetched_at) values('milestone-notice-test',jsonb_build_array(jsonb_build_object('milestoneId','ms','dueAt',current_date::text,'state','FUNDED')),now());
select public.queue_milestone_notice('milestone-notice-test','ms',current_date::text,'milestone_overdue','Overdue','Review due date');
select public.queue_milestone_notice('milestone-notice-test','ms',current_date::text,'milestone_overdue','Overdue','Review due date');
select pg_temp.check('overdue milestone queues one owner email',(select count(*) from public.milestone_email_outbox where contract_id='milestone-notice-test' and user_id='11111111-1111-1111-1111-111111111111'),1::bigint);
select pg_temp.check('overdue milestone queues manager email',(select count(*) from public.milestone_email_outbox where contract_id='milestone-notice-test' and user_id='33333333-3333-3333-3333-333333333333'),1::bigint);
select pg_temp.check('unrelated member gets no milestone email',(select count(*) from public.milestone_email_outbox where contract_id='milestone-notice-test' and user_id='55555555-5555-5555-5555-555555555555'),0::bigint);
set role authenticated;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select pg_temp.check('even owner cannot read private mail queue',(select count(*) from public.milestone_email_outbox),0::bigint);
do $$ begin
 perform public.queue_milestone_notice('milestone-notice-test','ms',current_date::text,'milestone_due','Fake','Fake');
 raise exception 'FAIL browser forged milestone alert';
exception when insufficient_privilege then raise notice 'PASS browser cannot forge milestone alert'; end $$;
reset role;
rollback;
