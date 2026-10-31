begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into auth.users(id,email,raw_user_meta_data) values
('9f000000-0000-0000-0000-000000000001','status-manager@test.example','{"workspace":"bidding"}'),
('9f000000-0000-0000-0000-000000000002','status-bidder@test.example','{"workspace":"bidding"}'),
('9f000000-0000-0000-0000-000000000003','status-outsider@test.example','{"workspace":"bidding"}'),
('9f000000-0000-0000-0000-000000000004','status-owner@test.example','{}');
select public.onboard_bidding_member('9f000000-0000-0000-0000-000000000001','manager',null,null);
select public.onboard_bidding_member('9f000000-0000-0000-0000-000000000002','bidder','9f000000-0000-0000-0000-000000000001',null);
update public.app_users set role='owner' where id='9f000000-0000-0000-0000-000000000004';
insert into public.bidding_members(user_id,bidding_role) values('9f000000-0000-0000-0000-000000000004','manager');
select public.assign_bidding_profile('aaaaaaaa-0000-0000-0000-000000000001','9f000000-0000-0000-0000-000000000002','{}'::uuid[]);
set local role authenticated;
set request.jwt.claim.sub='9f000000-0000-0000-0000-000000000002';
select public.save_bidding_record('9f000000-0000-0000-0000-000000000005','{"profileId":"aaaaaaaa-0000-0000-0000-000000000001","handlerId":"9f000000-0000-0000-0000-000000000002","source":"bid","stage":"submitted","title":"Retained work","referenceUrl":"https://www.upwork.com/jobs/~status-test","notes":"Retain these notes"}',null);
do $$ begin
 perform public.set_bidding_member_active('9f000000-0000-0000-0000-000000000001',false,true);
 raise exception 'FAIL bidder changed another account';
exception when insufficient_privilege then raise notice 'PASS bidder cannot change member status'; end $$;
set request.jwt.claim.sub='9f000000-0000-0000-0000-000000000001';
do $$ begin
 perform public.set_bidding_member_active('9f000000-0000-0000-0000-000000000002',false,true);
 raise exception 'FAIL manager changed member status';
exception when insufficient_privilege then raise notice 'PASS manager cannot change member status'; end $$;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select public.set_bidding_member_active('9f000000-0000-0000-0000-000000000002',false,true);
select pg_temp.check('deactivated member status is false',(select is_active from public.app_users where id='9f000000-0000-0000-0000-000000000002'),false);
select pg_temp.check('work notes retained after deactivation',(select notes from public.bidding_records where id='9f000000-0000-0000-0000-000000000005'),'Retain these notes');
select pg_temp.check('current assignment retained',(select count(*) from public.bidding_profile_assignments where bidder_id='9f000000-0000-0000-0000-000000000002' and ends_at is null),1::bigint);
select pg_temp.check('reporting retained',(select parent_id from public.bidding_members where user_id='9f000000-0000-0000-0000-000000000002'),'9f000000-0000-0000-0000-000000000001'::uuid);
set request.jwt.claim.sub='9f000000-0000-0000-0000-000000000002';
select pg_temp.check('inactive session cannot read bidding records',(select count(*) from public.bidding_records),0::bigint);
select pg_temp.check('inactive session has no imported profile access',public.can_view_bidding_import('aaaaaaaa-0000-0000-0000-000000000001'),false);
select pg_temp.check('inactive session has no inbox access',public.has_bidding_chat_access(),false);
do $$ begin
 perform public.set_bidding_member_active(auth.uid(),true,false);
 raise exception 'FAIL inactive user reactivated itself';
exception when insufficient_privilege then raise notice 'PASS inactive member cannot reactivate itself'; end $$;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
do $$ begin
 perform public.set_bidding_member_active('9f000000-0000-0000-0000-000000000002',true,true);
 raise exception 'FAIL stale status update accepted';
exception when raise_exception then if SQLERRM like 'FAIL%' then raise; end if; raise notice 'PASS stale status update rejected'; end $$;
select public.set_bidding_member_active('9f000000-0000-0000-0000-000000000002',true,false);
select public.set_bidding_member_active('9f000000-0000-0000-0000-000000000001',false,true);
select pg_temp.check('deactivating manager does not deactivate child',(select is_active from public.app_users where id='9f000000-0000-0000-0000-000000000002'),true);
select public.set_bidding_member_active('9f000000-0000-0000-0000-000000000001',true,false);
do $$ declare target uuid; begin
 foreach target in array array[auth.uid(),'9f000000-0000-0000-0000-000000000003'::uuid,'9f000000-0000-0000-0000-000000000004'::uuid] loop
  begin
   perform public.set_bidding_member_active(target,false,true);
   raise exception 'FAIL protected or non-bidding account changed';
  exception when raise_exception then if SQLERRM like 'FAIL%' then raise; end if; end;
 end loop;
 raise notice 'PASS self, owner and non-bidding accounts protected';
end $$;
select pg_temp.check('status audit entries saved',(select count(*) from public.activity_log where target_id='9f000000-0000-0000-0000-000000000002' and action in ('bidding.member_activated','bidding.member_deactivated')),2::bigint);
set request.jwt.claim.sub='9f000000-0000-0000-0000-000000000002';
select pg_temp.check('reactivation restores existing record access',(select count(*) from public.bidding_records where id='9f000000-0000-0000-0000-000000000005'),1::bigint);
select pg_temp.check('reactivation preserves global role',public.app_user_role()::text,'bidding_only');
rollback;
