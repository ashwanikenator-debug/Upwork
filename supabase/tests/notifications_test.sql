-- Runs in the same psql session after rls_test.sql, on disposable fixtures only.
begin;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into auth.users(id,email,raw_user_meta_data) values
 ('90000000-0000-0000-0000-000000000001','notify-owner@test.example','{"full_name":"Second Owner"}'),
 ('90000000-0000-0000-0000-000000000002','notify-manager@test.example','{"full_name":"Other Manager"}'),
 ('90000000-0000-0000-0000-000000000003','notify-lead@test.example','{"full_name":"Other Lead"}'),
 ('90000000-0000-0000-0000-000000000004','notify-member@test.example','{"full_name":"Assigned Member"}'),
 ('90000000-0000-0000-0000-000000000005','notify-inactive@test.example','{"full_name":"Inactive Owner"}');
update public.app_users set role='owner' where id in ('90000000-0000-0000-0000-000000000001','90000000-0000-0000-0000-000000000005');
update public.app_users set is_active=false where id='90000000-0000-0000-0000-000000000005';
update public.app_users set role='manager' where id='90000000-0000-0000-0000-000000000002';
update public.app_users set role='team_lead' where id='90000000-0000-0000-0000-000000000003';
update public.app_users set role='team_member' where id='90000000-0000-0000-0000-000000000004';
select public.set_team_lead_manager('90000000-0000-0000-0000-000000000003','90000000-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111');
select public.set_member_lead('90000000-0000-0000-0000-000000000004','44444444-4444-4444-4444-444444444444','11111111-1111-1111-1111-111111111111');
set constraints all immediate;
select pg_temp.check('manager assignment alerts reach TL assigned manager and owners',
 (select count(*) from public.portal_notifications where event_key='activity:'||(select max(id) from public.activity_log where target_id='90000000-0000-0000-0000-000000000003' and action='team.manager_changed')),4::bigint);
select pg_temp.check('reporting alerts reach member TL related manager and both owners',
 (select count(*) from public.portal_notifications where event_key='activity:'||(select max(id) from public.activity_log where target_id='90000000-0000-0000-0000-000000000004' and action='team.lead_changed')),5::bigint);
select pg_temp.check('unrelated managers do not receive member reporting alerts',
 (select count(*) from public.portal_notifications where user_id='90000000-0000-0000-0000-000000000002' and event_key='activity:'||(select max(id) from public.activity_log where target_id='90000000-0000-0000-0000-000000000004' and action='team.lead_changed')),0::bigint);

insert into public.up_contracts(contract_id,org_uid,title,status) values('notify_project','org1','Notification test project','ACTIVE');
set constraints all deferred;
select public.assign_project('notify_project','33333333-3333-3333-3333-333333333333','11111111-1111-1111-1111-111111111111');
set constraints all immediate;
set constraints all deferred;
select public.delegate_project('notify_project','90000000-0000-0000-0000-000000000004','33333333-3333-3333-3333-333333333333');
set constraints all immediate;
select pg_temp.check('delegation observes final manager and sends one event per recipient',
 (select count(*) from public.portal_notifications where event_key='activity:'||(select max(id) from public.activity_log where target_id='notify_project' and action='team.project_assigned')),5::bigint);
select pg_temp.check('delegating manager is not told they lost project responsibility',
 (select count(*) from public.portal_notifications where contract_id='notify_project' and user_id='33333333-3333-3333-3333-333333333333' and kind='project_removed'),0::bigint);
select pg_temp.check('project alerts never fan out to unrelated manager',
 (select count(*) from public.portal_notifications where contract_id='notify_project' and user_id='90000000-0000-0000-0000-000000000002'),0::bigint);
select pg_temp.check('inactive owner never gets alerts',
 (select count(*) from public.portal_notifications where user_id='90000000-0000-0000-0000-000000000005'),0::bigint);
create temporary table notification_counts as select count(*) as n from public.portal_notifications;
select public.assign_project('notify_project','90000000-0000-0000-0000-000000000004','11111111-1111-1111-1111-111111111111');
select pg_temp.check('same-assignee save creates no repeated alert',(select count(*) from public.portal_notifications),(select n from notification_counts));

set role authenticated;
set request.jwt.claim.sub='44444444-4444-4444-4444-444444444444';
select pg_temp.check('TL receives an actionable project alert',
 (select count(*) from jsonb_array_elements(public.portal_notification_feed('action',0,50)->'items') n where n->>'contract_id'='notify_project')>0,true);
select public.mark_all_portal_notifications_read(9223372036854775807);
select pg_temp.check('mark read does not complete project review',
 (select count(*) from jsonb_array_elements(public.portal_notification_feed('action',0,50)->'items') n where n->>'contract_id'='notify_project')>0,true);
select pg_temp.check('feed only exposes the recipient',
 (select count(*) from jsonb_array_elements(public.portal_notification_feed()->'items') n where n->>'user_id'<>auth.uid()::text),0::bigint);
do $$ begin
 perform public.publish_project_notification('notify_project','project_paused',auth.uid(),'forged');
 raise exception 'FAIL browser forged a notification';
exception when insufficient_privilege then raise notice 'PASS browser cannot publish alerts'; end $$;
reset role;
select pg_temp.check('mark-all does not mark other recipients read',
 (select count(*) from public.portal_notifications where user_id='90000000-0000-0000-0000-000000000004' and read_at is not null),0::bigint);

set constraints all deferred;
select public.confirm_project_execution('notify_project','90000000-0000-0000-0000-000000000004',5,'Test confirmed plan',1,'44444444-4444-4444-4444-444444444444');
set constraints all immediate;
update notification_counts set n=(select count(*) from public.portal_notifications);
set constraints all deferred;
select public.confirm_project_execution('notify_project','90000000-0000-0000-0000-000000000004',5,'Test confirmed plan',1,'44444444-4444-4444-4444-444444444444');
select public.set_execution_lead('notify_project','44444444-4444-4444-4444-444444444444','11111111-1111-1111-1111-111111111111');
set constraints all immediate;
select pg_temp.check('unchanged plan or TL save does not repeat an alert',(select count(*) from public.portal_notifications),(select n from notification_counts));
set role authenticated;
select pg_temp.check('confirmation resolves action-required independently of read state',
 (select count(*) from jsonb_array_elements(public.portal_notification_feed('action',0,50)->'items') n where n->>'contract_id'='notify_project'),0::bigint);
reset role;
update public.up_contracts set status='PAUSED' where contract_id='notify_project';
select pg_temp.check('pause notifies assigned member TL manager and owners',
 (select count(*) from public.portal_notifications where contract_id='notify_project' and kind='project_paused'),5::bigint);
update public.up_contracts set status='PAUSED' where contract_id='notify_project';
select pg_temp.check('repeated pause sync is deduplicated',
 (select count(*) from public.portal_notifications where contract_id='notify_project' and kind='project_paused'),5::bigint);
update public.up_contracts set status='ACTIVE' where contract_id='notify_project';
select pg_temp.check('reactivation notifies only responsible hierarchy and owners',
 (select count(*) from public.portal_notifications where contract_id='notify_project' and kind='activated' and activation_version=2),5::bigint);
set role authenticated;
select pg_temp.check('reactivation requires new TL action',
 (select count(*) from jsonb_array_elements(public.portal_notification_feed('action',0,50)->'items') n where n->>'contract_id'='notify_project')>0,true);
reset role;

set constraints all deferred;
select public.assign_project('notify_project','55555555-5555-5555-5555-555555555555','11111111-1111-1111-1111-111111111111');
set constraints all immediate;
select pg_temp.check('former worker receives a removal alert',
 (select count(*) from public.portal_notifications where contract_id='notify_project' and user_id='90000000-0000-0000-0000-000000000004' and kind='project_removed'),1::bigint);
savepoint no_notification_on_rollback;
select public.assign_project('notify_project','90000000-0000-0000-0000-000000000004','11111111-1111-1111-1111-111111111111');
rollback to savepoint no_notification_on_rollback;
select pg_temp.check('rolled back assignment does not leave alerts',
 (select count(*) from public.portal_notifications where contract_id='notify_project' and user_id='55555555-5555-5555-5555-555555555555' and kind='project_removed'),0::bigint);
set role anon;
set request.jwt.claim.sub='';
select pg_temp.check('anonymous notification feed is empty',jsonb_array_length(public.portal_notification_feed()->'items'),0);
reset role;
rollback;
\echo 'Notification checks passed.'
