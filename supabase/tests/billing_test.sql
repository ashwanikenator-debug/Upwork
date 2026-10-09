-- Isolated test database only.
begin;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into auth.users(id,email,raw_user_meta_data) values
 ('91000000-0000-0000-0000-000000000001','billing-lead@test.example','{"full_name":"Billing Lead"}'),
 ('91000000-0000-0000-0000-000000000002','billing-member@test.example','{"full_name":"Billing Member"}'),
 ('91000000-0000-0000-0000-000000000003','billing-outsider@test.example','{"full_name":"Other Member"}');
update public.app_users set role='team_lead' where id='91000000-0000-0000-0000-000000000001';
update public.app_users set role='team_member' where id in ('91000000-0000-0000-0000-000000000002','91000000-0000-0000-0000-000000000003');
select public.set_team_lead_manager('91000000-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333333','11111111-1111-1111-1111-111111111111');
select public.set_member_lead('91000000-0000-0000-0000-000000000002','91000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111');
insert into public.up_contracts(contract_id,org_uid,status,contract_type,weekly_hours_limit,started_at)
values('billing_test','org1','ACTIVE','HOURLY',20,now()-interval '1 year');
select public.assign_project('billing_test','91000000-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111');
select public.set_execution_lead('billing_test','91000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111');
update public.up_contracts set weekly_hours_limit=20 where contract_id='billing_test';
select pg_temp.check('unchanged sync creates only baseline',(select count(*) from public.contract_limit_observations where contract_id='billing_test'),1::bigint);
update public.up_contracts set weekly_hours_limit=30 where contract_id='billing_test';
select pg_temp.check('changed Upwork limit creates history',(select count(*) from public.contract_limit_observations where contract_id='billing_test'),2::bigint);
select pg_temp.check('history preserves previous value',(select old_limit from public.contract_limit_observations where contract_id='billing_test' and not baseline),20::numeric);
set role authenticated;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
select pg_temp.check('manager has billing access',public.can_read_billing(),true);
select public.set_billing_report_access('91000000-0000-0000-0000-000000000002',true);
do $$ begin
  perform public.set_billing_report_access('91000000-0000-0000-0000-000000000003',true);
  raise exception 'FAIL manager granted outsider';
exception when insufficient_privilege then raise notice 'PASS manager cannot grant outside reporting team'; end $$;
set request.jwt.claim.sub='91000000-0000-0000-0000-000000000002';
select pg_temp.check('granted member sees billing',public.can_read_billing(),true);
select pg_temp.check('billing access does not grant all chats',public.can_read_all_conversations(),false);
do $$ begin
  perform public.set_billing_report_access('91000000-0000-0000-0000-000000000003',true);
  raise exception 'FAIL member delegated access';
exception when insufficient_privilege then raise notice 'PASS member cannot delegate billing access'; end $$;
do $$ begin
  insert into public.contract_limit_observations(contract_id,new_limit) values('forged',200);
  raise exception 'FAIL member forged limit history';
exception when insufficient_privilege then raise notice 'PASS limit history cannot be forged'; end $$;
set request.jwt.claim.sub='91000000-0000-0000-0000-000000000001';
select public.recommend_project_hours('billing_test',date_trunc('week',now() at time zone 'UTC')::date,40,'Extra delivery effort requested');
select public.recommend_project_hours('billing_test',date_trunc('week',now() at time zone 'UTC')::date,40,'Extra delivery effort requested');
select pg_temp.check('TL recommendation is idempotent',(select count(*) from public.project_hour_recommendations where contract_id='billing_test'),1::bigint);
reset role;
select pg_temp.check('recommendation does not change Upwork limit',(select weekly_hours_limit from public.up_contracts where contract_id='billing_test'),30::numeric);
select pg_temp.check('recommendation records actor',(select author_id from public.project_hour_recommendations where contract_id='billing_test'),'91000000-0000-0000-0000-000000000001'::uuid);
set role authenticated;
set request.jwt.claim.sub='91000000-0000-0000-0000-000000000003';
select pg_temp.check('ungranted member cannot see billing',public.can_read_billing(),false);
select pg_temp.check('ungranted member cannot read history',(select count(*) from public.contract_limit_observations),0::bigint);
do $$ begin
  perform public.recommend_project_hours('billing_test',date_trunc('week',now() at time zone 'UTC')::date,100,'Forged');
  raise exception 'FAIL unrelated member recommended hours';
exception when insufficient_privilege then raise notice 'PASS unrelated member cannot recommend'; end $$;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
select public.set_billing_report_access('91000000-0000-0000-0000-000000000002',false);
set request.jwt.claim.sub='91000000-0000-0000-0000-000000000002';
select pg_temp.check('billing revocation is immediate',public.can_read_billing(),false);
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select public.set_member_lead('91000000-0000-0000-0000-000000000002','44444444-4444-4444-4444-444444444444','11111111-1111-1111-1111-111111111111');
set role authenticated;
select public.set_billing_report_access('91000000-0000-0000-0000-000000000003',true);
reset role;
set role anon;
set request.jwt.claim.sub='';
select pg_temp.check('anonymous billing rows remain private',(select count(*) from public.contract_limit_observations),0::bigint);
select pg_temp.check('anonymous cannot read billing retry metadata',(select count(*) from public.billing_sync_attempts),0::bigint);
do $$ begin
  insert into public.billing_sync_attempts(profile_id,work_date,outcome) values('10000000-0000-0000-0000-000000000001',current_date,'complete');
  raise exception 'FAIL anonymous forged billing progress';
exception when insufficient_privilege then raise notice 'PASS anonymous cannot forge billing progress'; end $$;
set role authenticated;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
do $$ begin
  insert into public.billing_sync_attempts(profile_id,work_date,outcome) values('10000000-0000-0000-0000-000000000001',current_date,'complete');
  raise exception 'FAIL authenticated owner forged billing progress';
exception when insufficient_privilege then raise notice 'PASS even owner cannot forge sync progress through browser'; end $$;
reset role;
rollback;
