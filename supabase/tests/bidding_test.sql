begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into auth.users(id,email) values
 ('96000000-0000-0000-0000-000000000001','bidding-m1@test.example'),
 ('96000000-0000-0000-0000-000000000002','bidding-m2@test.example'),
 ('96000000-0000-0000-0000-000000000003','bidding-l1@test.example'),
 ('96000000-0000-0000-0000-000000000004','bidding-l2@test.example'),
 ('96000000-0000-0000-0000-000000000005','bidding-b1@test.example'),
 ('96000000-0000-0000-0000-000000000006','bidding-b2@test.example');
select public.set_bidding_member('96000000-0000-0000-0000-000000000001','manager',null);
select public.set_bidding_member('96000000-0000-0000-0000-000000000002','manager',null);
select public.set_bidding_member('96000000-0000-0000-0000-000000000003','team_lead','96000000-0000-0000-0000-000000000001');
select public.set_bidding_member('96000000-0000-0000-0000-000000000004','team_lead','96000000-0000-0000-0000-000000000002');
select public.set_bidding_member('96000000-0000-0000-0000-000000000005','bidder','96000000-0000-0000-0000-000000000003');
select public.set_bidding_member('96000000-0000-0000-0000-000000000006','bidder','96000000-0000-0000-0000-000000000004');
select pg_temp.check('bidding reporting does not change portal role',(select role::text from public.app_users where id='96000000-0000-0000-0000-000000000001'),'bidder');
do $$ begin
  begin
    perform public.set_bidding_member('96000000-0000-0000-0000-000000000005','bidder','96000000-0000-0000-0000-000000000001');
    raise exception 'FAIL bidder accepted manager parent';
  exception when raise_exception then if SQLERRM like 'FAIL%' then raise; end if; end;
  begin
    perform public.set_bidding_member('96000000-0000-0000-0000-000000000001','bidder','96000000-0000-0000-0000-000000000003');
    raise exception 'FAIL role change orphaned descendants';
  exception when raise_exception then if SQLERRM like 'FAIL%' then raise; end if; end;
  raise notice 'PASS invalid hierarchy and cyclic role changes rejected';
end $$;
set local role authenticated;
select pg_temp.check('owner sees all bidding teams',(select count(*) from public.bidding_members),6::bigint);
set request.jwt.claim.sub='96000000-0000-0000-0000-000000000001';
select pg_temp.check('bidding manager sees only own hierarchy',(select count(*) from public.bidding_members),3::bigint);
do $$ begin
  perform public.set_bidding_member('96000000-0000-0000-0000-000000000006','bidder','96000000-0000-0000-0000-000000000003');
  raise exception 'FAIL manager granted cross-team access';
exception when insufficient_privilege then raise notice 'PASS non-owner cannot change reporting'; end $$;
set request.jwt.claim.sub='96000000-0000-0000-0000-000000000005';
select pg_temp.check('bidder sees self and reporting chain only',(select count(*) from public.bidding_members),3::bigint);
select pg_temp.check('bidder cannot see unrelated bidder',public.can_view_bidding_member('96000000-0000-0000-0000-000000000006'),false);
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
update public.app_users set is_active=false where id='96000000-0000-0000-0000-000000000005';
set local role authenticated;
set request.jwt.claim.sub='96000000-0000-0000-0000-000000000005';
select pg_temp.check('inactive account cannot read bidding',(select count(*) from public.bidding_members),0::bigint);
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select public.set_bidding_member('96000000-0000-0000-0000-000000000003','team_lead','96000000-0000-0000-0000-000000000002');
set local role authenticated;
set request.jwt.claim.sub='96000000-0000-0000-0000-000000000001';
select pg_temp.check('old manager loses moved team immediately',(select count(*) from public.bidding_members),1::bigint);
set request.jwt.claim.sub='44444444-4444-4444-4444-444444444444';
select pg_temp.check('unassigned account sees no bidding team',(select count(*) from public.bidding_members),0::bigint);
reset role;
select pg_temp.check('bidding edits recorded in audit',(select count(*) from public.activity_log where action='bidding.reporting_changed'),7::bigint);
rollback;
