begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into auth.users(id,email,raw_user_meta_data) values
('98000000-0000-0000-0000-000000000001','new-bidding-manager@test.example','{"workspace":"bidding","full_name":"Manager"}'),
('98000000-0000-0000-0000-000000000002','new-bidding-lead@test.example','{"workspace":"bidding"}'),
('98000000-0000-0000-0000-000000000003','new-bidding-bidder@test.example','{"workspace":"bidding"}');
select pg_temp.check('new bidding identity is isolated immediately',(select role::text from public.app_users where id='98000000-0000-0000-0000-000000000001'),'bidding_only');
select public.onboard_bidding_member('98000000-0000-0000-0000-000000000001','manager',null,'+919876543210');
select public.onboard_bidding_member('98000000-0000-0000-0000-000000000002','team_lead','98000000-0000-0000-0000-000000000001',null);
select public.onboard_bidding_member('98000000-0000-0000-0000-000000000003','bidder','98000000-0000-0000-0000-000000000002',null);
select pg_temp.check('bidding phone persisted privately',(select whatsapp_phone from public.member_contacts where user_id='98000000-0000-0000-0000-000000000001'),'+919876543210');
select public.onboard_bidding_member('11111111-1111-1111-1111-111111111111','manager',null,null);
select pg_temp.check('existing owner keeps owner role',(select role::text from public.app_users where id='11111111-1111-1111-1111-111111111111'),'owner');
set local role authenticated;
set request.jwt.claim.sub='98000000-0000-0000-0000-000000000001';
select pg_temp.check('bidding manager sees own team',(select count(*) from public.bidding_members),3::bigint);
select pg_temp.check('bidding manager sees no SEO directory',(select count(*) from public.app_users),1::bigint);
select pg_temp.check('bidding manager sees no client profiles',(select count(*) from public.v_profile_room_counts),0::bigint);
select pg_temp.check('bidding manager sees no client rooms',(select count(*) from public.up_rooms),0::bigint);
select pg_temp.check('bidding manager has no delivery access',public.can_use_delivery_data(),false);
do $$ begin
  perform public.onboard_bidding_member('98000000-0000-0000-0000-000000000003','manager',null,null);
  raise exception 'FAIL bidding manager created access';
exception when insufficient_privilege then raise notice 'PASS onboarding rejects non-owner'; end $$;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
do $$ begin
  begin
    perform public.onboard_bidding_member('98000000-0000-0000-0000-000000000003','bidder','98000000-0000-0000-0000-000000000003','+919999999999');
    raise exception 'FAIL invalid onboarding hierarchy';
  exception when raise_exception then if SQLERRM like 'FAIL%' then raise; end if; end;
  raise notice 'PASS invalid onboarding rejected atomically';
end $$;
select pg_temp.check('failed onboarding did not save phone',(select count(*) from public.member_contacts where user_id='98000000-0000-0000-0000-000000000003'),0::bigint);
rollback;
