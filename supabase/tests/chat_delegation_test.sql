-- Disposable database only. No production assignment or client messages.
begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into auth.users(id,email) values
 ('93000000-0000-0000-0000-000000000001','lead-delegation@test.example'),
 ('93000000-0000-0000-0000-000000000002','member-delegation@test.example'),
 ('93000000-0000-0000-0000-000000000003','outsider-delegation@test.example'),
 ('93000000-0000-0000-0000-000000000004','other-lead-delegation@test.example');
update public.app_users set role='team_lead' where id in ('93000000-0000-0000-0000-000000000001','93000000-0000-0000-0000-000000000004');
update public.app_users set role='team_member' where id in ('93000000-0000-0000-0000-000000000002','93000000-0000-0000-0000-000000000003');
insert into public.team_workload_settings(user_id,lead_id,manager_id) values
 ('93000000-0000-0000-0000-000000000001',null,'33333333-3333-3333-3333-333333333333'),
 ('93000000-0000-0000-0000-000000000002','93000000-0000-0000-0000-000000000001',null),
 ('93000000-0000-0000-0000-000000000003','93000000-0000-0000-0000-000000000004',null);
insert into public.up_contracts(contract_id,org_uid,title,status,weekly_hours_limit) values('delegation_test','org1','Delegation test','ACTIVE',20);
insert into public.up_rooms(room_id,org_uid,contract_id,contract_status) values
 ('delegation_chat_a','org1','delegation_test','ACTIVE'),('delegation_chat_b','org1','delegation_test','ACTIVE'),('delegation_unlinked','org1',null,'ACTIVE');
insert into public.room_profiles(room_id,profile_id) values
 ('delegation_chat_a','aaaaaaaa-0000-0000-0000-000000000001'),('delegation_chat_b','aaaaaaaa-0000-0000-0000-000000000001'),('delegation_unlinked','aaaaaaaa-0000-0000-0000-000000000001');
select public.assign_project('delegation_test','93000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111');
update public.project_assignments set manager_id='33333333-3333-3333-3333-333333333333' where contract_id='delegation_test';
insert into public.assignments(target_type,target_id,assigned_to) values('room','delegation_unlinked','93000000-0000-0000-0000-000000000001');

-- Reproduce the legacy direct-write failure before verifying the transaction.
do $$ begin
 update public.assignments set assigned_to='93000000-0000-0000-0000-000000000002' where target_id='delegation_chat_a';
 raise exception 'FAIL legacy project/chat divergence allowed';
exception when sqlstate 'P0001' then if sqlerrm like 'FAIL%' then raise; end if;
 raise notice 'PASS legacy assignment error reproduced'; end $$;
select public.assign_conversation('delegation_chat_a','93000000-0000-0000-0000-000000000002','93000000-0000-0000-0000-000000000001','93000000-0000-0000-0000-000000000001');
select pg_temp.check('delegation moves both linked chats',(select count(*) from public.assignments where target_id in ('delegation_chat_a','delegation_chat_b') and assigned_to='93000000-0000-0000-0000-000000000002'),2::bigint);
select pg_temp.check('delegation retains manager',(select manager_id::text from public.project_assignments where contract_id='delegation_test'),'33333333-3333-3333-3333-333333333333');
select pg_temp.check('delegation retains responsible lead',public.room_team_lead('delegation_chat_a')::text,'93000000-0000-0000-0000-000000000001');
select pg_temp.check('no whole profile grants created',(select count(*) from public.profile_grants where user_id::text like '93000000%'),0::bigint);
select public.assign_conversation('delegation_unlinked','93000000-0000-0000-0000-000000000002','93000000-0000-0000-0000-000000000001','93000000-0000-0000-0000-000000000001');
select pg_temp.check('standalone chat retains TL',public.room_team_lead('delegation_unlinked')::text,'93000000-0000-0000-0000-000000000001');
do $$ begin
 perform public.assign_conversation('delegation_chat_a','93000000-0000-0000-0000-000000000003','93000000-0000-0000-0000-000000000001','93000000-0000-0000-0000-000000000002');
 raise exception 'FAIL other-team member accepted';
exception when insufficient_privilege then raise notice 'PASS cross-team target rejected'; end $$;
do $$ begin
 perform public.assign_conversation('delegation_chat_a','93000000-0000-0000-0000-000000000003','93000000-0000-0000-0000-000000000004','93000000-0000-0000-0000-000000000002');
 raise exception 'FAIL unrelated TL took project';
exception when insufficient_privilege then raise notice 'PASS other TL cannot route project'; end $$;
do $$ begin
 perform public.assign_conversation('delegation_chat_a','93000000-0000-0000-0000-000000000002','93000000-0000-0000-0000-000000000001',null);
 raise exception 'FAIL stale assignment overwritten';
exception when sqlstate 'P0001' then if sqlerrm like 'FAIL%' then raise; end if;
 raise notice 'PASS stale assignment rejected'; end $$;
set role authenticated;
set request.jwt.claim.sub='93000000-0000-0000-0000-000000000002';
select pg_temp.check('member sees all delegated chats via RLS',(select count(*) from public.up_rooms where room_id like 'delegation_%'),3::bigint);
select pg_temp.check('member cannot self-route',(public.chat_assignment_context('delegation_chat_a')->>'canAssign')::boolean,false);
select pg_temp.check('member has no direct-send grant',(select count(*) from public.profiles_for_room('delegation_chat_a') where can_send),0::bigint);
do $$ begin
 perform public.assign_conversation('delegation_chat_a',auth.uid(),'93000000-0000-0000-0000-000000000001',auth.uid());
 raise exception 'FAIL browser forged actor';
exception when insufficient_privilege then raise notice 'PASS browser cannot forge TL actor'; end $$;
set request.jwt.claim.sub='93000000-0000-0000-0000-000000000001';
select pg_temp.check('TL keeps visibility after delegation',(select count(*) from public.up_rooms where room_id like 'delegation_%'),3::bigint);
select pg_temp.check('TL can see new assignee',(select count(*) from public.assignments where target_id like 'delegation_%'),3::bigint);
select pg_temp.check('TL picker contains only own member',jsonb_array_length(public.chat_assignment_context('delegation_chat_a')->'memberIds'),1);
select pg_temp.check('TL remains an approver',(select count(*) from public.v_room_participants where room_id='delegation_chat_a' and user_id=auth.uid() and can_send),1::bigint);
select pg_temp.check('TL retains server-side sending authorization',(select count(*) from public.profiles_for_room('delegation_chat_a') where can_send),1::bigint);
reset role;
delete from public.room_profiles where room_id='delegation_unlinked';
set role authenticated;
set request.jwt.claim.sub='93000000-0000-0000-0000-000000000001';
select pg_temp.check('TL keeps unlinked chat while profile link is pending',(select count(*) from public.up_rooms where room_id='delegation_unlinked'),1::bigint);
reset role;
select public.confirm_project_execution('delegation_test','93000000-0000-0000-0000-000000000002',75,'Assigned work above old cap',1,'93000000-0000-0000-0000-000000000001');
select pg_temp.check('single project above 50 hours accepted',public.execution_confirmed_hours('93000000-0000-0000-0000-000000000002'),75::numeric);
select pg_temp.check('Upwork billing limit unchanged',(select weekly_hours_limit from public.up_contracts where contract_id='delegation_test'),20::numeric);
set role authenticated;
set request.jwt.claim.sub='93000000-0000-0000-0000-000000000004';
select pg_temp.check('unrelated TL sees none of the chats',(select count(*) from public.up_rooms where room_id like 'delegation_%'),0::bigint);
reset role;
-- An owner transferring the project must not leave automatic TL access behind.
select public.assign_project('delegation_test','33333333-3333-3333-3333-333333333333','11111111-1111-1111-1111-111111111111');
set role authenticated;
set request.jwt.claim.sub='93000000-0000-0000-0000-000000000001';
select pg_temp.check('former TL loses automatic access on ownership transfer',(select count(*) from public.up_rooms where room_id in ('delegation_chat_a','delegation_chat_b')),0::bigint);
reset role;
rollback;
