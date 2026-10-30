begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into auth.users(id,email,raw_user_meta_data) values
('9c000000-0000-0000-0000-000000000001','connect-manager1@test.example','{"workspace":"bidding"}'),
('9c000000-0000-0000-0000-000000000002','connect-manager2@test.example','{"workspace":"bidding"}'),
('9c000000-0000-0000-0000-000000000003','connect-bidder@test.example','{"workspace":"bidding"}');
select public.onboard_bidding_member('9c000000-0000-0000-0000-000000000001','manager',null,null);
select public.onboard_bidding_member('9c000000-0000-0000-0000-000000000002','manager',null,null);
select public.onboard_bidding_member('9c000000-0000-0000-0000-000000000003','bidder','9c000000-0000-0000-0000-000000000001',null);
create function pg_temp.connection_payload(identity text) returns jsonb language sql as $$
 select jsonb_build_object('label','Test connected profile','org_uid',identity,'upwork_user_id',identity,
 'key_version',1,'access_token_ct','test-ciphertext','access_token_iv','test-iv','access_token_tag','test-tag',
 'refresh_token_ct','test-ciphertext','refresh_token_iv','test-iv','refresh_token_tag','test-tag');
$$;
set local role authenticated;
select pg_temp.check('owner can connect bidding profiles',public.can_connect_bidding_profile(),true);
set request.jwt.claim.sub='9c000000-0000-0000-0000-000000000003';
select pg_temp.check('bidder cannot connect profiles',public.can_connect_bidding_profile(),false);
set request.jwt.claim.sub='9c000000-0000-0000-0000-000000000001';
select pg_temp.check('bidding manager can connect',public.can_connect_bidding_profile(),true);
select pg_temp.check('manager without connections has no inbox',public.has_bidding_chat_access(),false);
do $$ begin
 perform public.store_bidding_profile(auth.uid(),pg_temp.connection_payload('connect-1'));
 raise exception 'FAIL direct authenticated connection stored';
exception when insufficient_privilege then raise notice 'PASS OAuth completion is server-only'; end $$;
set local role service_role;
select public.store_bidding_profile('9c000000-0000-0000-0000-000000000001',pg_temp.connection_payload('connect-1'));
select public.store_bidding_profile('9c000000-0000-0000-0000-000000000001',pg_temp.connection_payload('connect-1'));
do $$ begin
 perform public.store_bidding_profile('9c000000-0000-0000-0000-000000000002',pg_temp.connection_payload('connect-1'));
 raise exception 'FAIL manager took over another connection';
exception when insufficient_privilege then raise notice 'PASS other manager cannot take over connection'; end $$;
select public.store_bidding_profile('11111111-1111-1111-1111-111111111111',pg_temp.connection_payload('owner-connect'));
do $$ begin
 perform public.store_bidding_profile('9c000000-0000-0000-0000-000000000002',pg_temp.connection_payload('owner-connect'));
 raise exception 'FAIL manager claimed central owner profile';
exception when insufficient_privilege then raise notice 'PASS central profile requires owner review'; end $$;
reset role;
select pg_temp.check('same-manager reconnect is idempotent',(select count(*) from public.upwork_profiles where org_uid='connect-1'),1::bigint);
select pg_temp.check('connection creates no legacy whole-profile grants',(select count(*) from public.profile_grants where user_id='9c000000-0000-0000-0000-000000000001'),0::bigint);
select pg_temp.check('connection preserves global role',(select role::text from public.app_users where id='9c000000-0000-0000-0000-000000000001'),'bidding_only');
insert into public.up_rooms(room_id,org_uid,room_name,contract_status) values('connect-chat','connect-1','Own chat','ACTIVE');
insert into public.room_profiles(room_id,profile_id) select 'connect-chat',id from public.upwork_profiles where org_uid='connect-1';
set local role authenticated;
set request.jwt.claim.sub='9c000000-0000-0000-0000-000000000001';
select pg_temp.check('manager sees connected profile without assignment',jsonb_array_length(public.bidding_tracker_options()->'profiles'),1);
select pg_temp.check('manager can open inbox',public.has_bidding_chat_access(),true);
select pg_temp.check('manager sees only connected chat',(select count(*) from public.up_rooms),1::bigint);
select pg_temp.check('manager sees one inbox profile',(select count(*) from public.visible_profile_ids()),1::bigint);
select pg_temp.check('manager may reply to connected chat',(select bool_or(can_send) from public.profiles_for_room('connect-chat')),true);
select pg_temp.check('manager cannot reply to unrelated chat',(select count(*) from public.profiles_for_room('room_bo')),0::bigint);
select pg_temp.check('OAuth token vault remains hidden',(select count(*) from public.upwork_profiles),0::bigint);
set request.jwt.claim.sub='9c000000-0000-0000-0000-000000000002';
select pg_temp.check('other manager sees no connected chat',(select count(*) from public.up_rooms),0::bigint);
select pg_temp.check('other manager sees no connection metadata',jsonb_array_length(public.bidding_tracker_options()->'profiles'),0);
select pg_temp.check('other manager cannot inspect connection helper',(select count(*) from public.bidding_chat_profile_ids('9c000000-0000-0000-0000-000000000001')),0::bigint);
set request.jwt.claim.sub='9c000000-0000-0000-0000-000000000003';
select pg_temp.check('bidder does not inherit manager chats',(select count(*) from public.up_rooms),0::bigint);
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
update public.app_users set is_active=false where id='9c000000-0000-0000-0000-000000000001';
set local role authenticated;
set request.jwt.claim.sub='9c000000-0000-0000-0000-000000000001';
select pg_temp.check('inactive manager cannot connect',public.can_connect_bidding_profile(),false);
select pg_temp.check('inactive manager loses chat access',public.has_bidding_chat_access(),false);
select pg_temp.check('inactive manager cannot read chats',(select count(*) from public.up_rooms),0::bigint);
set local role service_role;
do $$ begin
 perform public.store_bidding_profile('9c000000-0000-0000-0000-000000000001',pg_temp.connection_payload('connect-1'));
 raise exception 'FAIL inactive manager reconnected';
exception when insufficient_privilege then raise notice 'PASS inactive manager cannot finish connection'; end $$;
rollback;
