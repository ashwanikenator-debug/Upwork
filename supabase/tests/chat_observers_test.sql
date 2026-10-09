begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into auth.users(id,email) values
 ('94000000-0000-0000-0000-000000000001','observer-lead@test.example'),
 ('94000000-0000-0000-0000-000000000002','observer-primary@test.example'),
 ('94000000-0000-0000-0000-000000000003','observer-one@test.example'),
 ('94000000-0000-0000-0000-000000000004','observer-two@test.example'),
 ('94000000-0000-0000-0000-000000000005','observer-outsider@test.example');
update public.app_users set role='team_lead' where id='94000000-0000-0000-0000-000000000001';
update public.app_users set role='team_member' where id::text like '94000000%' and id<>'94000000-0000-0000-0000-000000000001';
insert into public.team_workload_settings(user_id,lead_id) select id,'94000000-0000-0000-0000-000000000001'::uuid from public.app_users where id in
 ('94000000-0000-0000-0000-000000000002','94000000-0000-0000-0000-000000000003','94000000-0000-0000-0000-000000000004');
insert into public.up_contracts(contract_id,org_uid,title,status,weekly_hours_limit) values('observer_project','org1','Observer test','ACTIVE',20);
insert into public.up_rooms(room_id,org_uid,contract_id,contract_status) values('observer_a','org1','observer_project','ACTIVE'),('observer_b','org1','observer_project','ACTIVE');
insert into public.room_profiles(room_id,profile_id) values('observer_a','aaaaaaaa-0000-0000-0000-000000000001'),('observer_b','aaaaaaaa-0000-0000-0000-000000000001');
select public.assign_project('observer_project','94000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111');
select public.confirm_project_execution('observer_project','94000000-0000-0000-0000-000000000002',20,'Primary does the work',1,'94000000-0000-0000-0000-000000000001');
select public.set_chat_observer('observer_a','94000000-0000-0000-0000-000000000003',true,'94000000-0000-0000-0000-000000000001','94000000-0000-0000-0000-000000000002');
select public.set_chat_observer('observer_a','94000000-0000-0000-0000-000000000004',true,'94000000-0000-0000-0000-000000000001','94000000-0000-0000-0000-000000000002');
select public.set_chat_observer('observer_a','94000000-0000-0000-0000-000000000004',true,'94000000-0000-0000-0000-000000000001','94000000-0000-0000-0000-000000000002');
select pg_temp.check('two secondary members, retry does not duplicate',(select count(*) from public.chat_observers where room_id='observer_a'),2::bigint);
select pg_temp.check('primary hours counted once',public.execution_confirmed_hours('94000000-0000-0000-0000-000000000002'),20::numeric);
select pg_temp.check('secondary one hours zero',public.execution_confirmed_hours('94000000-0000-0000-0000-000000000003'),0::numeric);
select pg_temp.check('secondary two hours zero',public.execution_confirmed_hours('94000000-0000-0000-0000-000000000004'),0::numeric);
select pg_temp.check('only primary owns project',public.execution_worker('observer_project')::text,'94000000-0000-0000-0000-000000000002');
select pg_temp.check('secondaries never enter working assignments',(select count(*) from public.assignments where assigned_to in ('94000000-0000-0000-0000-000000000003','94000000-0000-0000-0000-000000000004')),0::bigint);
do $$ begin
 perform public.set_chat_observer('observer_a','94000000-0000-0000-0000-000000000005',true,'94000000-0000-0000-0000-000000000001','94000000-0000-0000-0000-000000000002');
 raise exception 'FAIL outside team accepted';
exception when insufficient_privilege then raise notice 'PASS secondary rejects other team'; end $$;
do $$ begin
 perform public.set_chat_observer('observer_a','94000000-0000-0000-0000-000000000002',true,'94000000-0000-0000-0000-000000000001','94000000-0000-0000-0000-000000000002');
 raise exception 'FAIL primary duplicated as secondary';
exception when sqlstate 'P0001' then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'PASS primary cannot also be secondary'; end $$;
do $$ begin
 perform public.set_chat_observer('observer_a','94000000-0000-0000-0000-000000000004',true,'94000000-0000-0000-0000-000000000001',null);
 raise exception 'FAIL stale primary accepted';
exception when sqlstate 'P0001' then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'PASS secondary rejects stale primary'; end $$;
set role authenticated;
set request.jwt.claim.sub='94000000-0000-0000-0000-000000000003';
select pg_temp.check('secondary sees exactly its one chat',(select count(*) from public.up_rooms where room_id like 'observer_%'),1::bigint);
select pg_temp.check('secondary has no direct send',(select count(*) from public.profiles_for_room('observer_a') where can_send),0::bigint);
select pg_temp.check('secondary can pull messages using read profile',(select count(*) from public.profiles_for_room('observer_a')),1::bigint);
select pg_temp.check('secondary marked view only',(public.chat_assignment_context('observer_a')->>'secondaryOnly')::boolean,true);
select pg_temp.check('secondary cannot route',(public.chat_assignment_context('observer_a')->>'canAssign')::boolean,false);
select pg_temp.check('secondary sees both observer names',jsonb_array_length(public.chat_assignment_context('observer_a')->'observers'),2);
select pg_temp.check('secondary profile filter available',(select count(*) from public.v_profile_room_counts where profile_id='aaaaaaaa-0000-0000-0000-000000000001'),1::bigint);
do $$ begin
 perform public.waive_room_reply('observer_a',true);
 raise exception 'FAIL secondary waived reply';
exception when insufficient_privilege then raise notice 'PASS secondary cannot waive pending reply'; end $$;
do $$ begin
 insert into public.internal_notes(target_type,target_id,author_id,body) values('room','observer_a',auth.uid(),'not allowed');
 raise exception 'FAIL secondary wrote note';
exception when insufficient_privilege then raise notice 'PASS secondary cannot write internal note'; end $$;
do $$ begin
 perform public.set_chat_observer('observer_a','94000000-0000-0000-0000-000000000005',true,'94000000-0000-0000-0000-000000000001','94000000-0000-0000-0000-000000000002');
 raise exception 'FAIL secondary forged TL';
exception when insufficient_privilege then raise notice 'PASS browser cannot forge observer actor'; end $$;
reset role;
do $$ begin
 insert into public.outbound_drafts(room_id,author_id,owner_id,body) values('observer_a','94000000-0000-0000-0000-000000000003','11111111-1111-1111-1111-111111111111','Do not send');
 raise exception 'FAIL read-only secondary draft inserted through service';
exception when insufficient_privilege then raise notice 'PASS secondary draft bypass blocked'; end $$;
update public.app_users set is_active=false where id='94000000-0000-0000-0000-000000000003';
select pg_temp.check('inactive secondary loses visibility',public.is_chat_observer('observer_a','94000000-0000-0000-0000-000000000003'),false);
update public.app_users set is_active=true where id='94000000-0000-0000-0000-000000000003';
update public.team_workload_settings set lead_id=null where user_id='94000000-0000-0000-0000-000000000003';
select pg_temp.check('secondary leaving TL team loses grant',public.is_chat_observer('observer_a','94000000-0000-0000-0000-000000000003'),false);
update public.team_workload_settings set lead_id='94000000-0000-0000-0000-000000000001' where user_id='94000000-0000-0000-0000-000000000003';
select public.set_chat_observer('observer_a','94000000-0000-0000-0000-000000000003',false,'94000000-0000-0000-0000-000000000001','94000000-0000-0000-0000-000000000002');
select pg_temp.check('removal revokes observer visibility',public.is_chat_observer('observer_a','94000000-0000-0000-0000-000000000003'),false);
select public.assign_conversation('observer_a','94000000-0000-0000-0000-000000000004','94000000-0000-0000-0000-000000000001','94000000-0000-0000-0000-000000000002');
select pg_temp.check('promoted primary removed from secondary',(select count(*) from public.chat_observers where room_id='observer_a'),0::bigint);
select pg_temp.check('promotion does not silently retain old primary as observer',public.is_chat_observer('observer_a','94000000-0000-0000-0000-000000000002'),false);
rollback;
