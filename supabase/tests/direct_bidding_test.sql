begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into auth.users(id,email,raw_user_meta_data) values
('99000000-0000-0000-0000-000000000001','direct-manager1@test.example','{"workspace":"bidding"}'),
('99000000-0000-0000-0000-000000000002','direct-manager2@test.example','{"workspace":"bidding"}'),
('99000000-0000-0000-0000-000000000003','direct-lead@test.example','{"workspace":"bidding"}'),
('99000000-0000-0000-0000-000000000004','direct-bidder@test.example','{"workspace":"bidding"}');
select public.onboard_bidding_member('99000000-0000-0000-0000-000000000001','manager',null,null);
select public.onboard_bidding_member('99000000-0000-0000-0000-000000000002','manager',null,null);
select public.onboard_bidding_member('99000000-0000-0000-0000-000000000003','team_lead','99000000-0000-0000-0000-000000000001',null);
select public.onboard_bidding_member('99000000-0000-0000-0000-000000000004','bidder','99000000-0000-0000-0000-000000000001',null);
set local role authenticated;
set request.jwt.claim.sub='99000000-0000-0000-0000-000000000001';
select pg_temp.check('manager sees direct bidder and own lead',(select count(*) from public.bidding_members),3::bigint);
set request.jwt.claim.sub='99000000-0000-0000-0000-000000000003';
select pg_temp.check('team lead does not inherit manager direct bidders',public.can_view_bidding_member('99000000-0000-0000-0000-000000000004'),false);
set request.jwt.claim.sub='99000000-0000-0000-0000-000000000004';
select pg_temp.check('direct bidder sees only self and manager',(select count(*) from public.bidding_members),2::bigint);
select pg_temp.check('direct bidder still cannot read client chats',(select count(*) from public.up_rooms),0::bigint);
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
-- Saving the existing manager is legal when they already have direct bidders.
select public.set_bidding_member('99000000-0000-0000-0000-000000000001','manager',null);
select public.set_bidding_member('99000000-0000-0000-0000-000000000004','bidder','99000000-0000-0000-0000-000000000002');
set local role authenticated;
set request.jwt.claim.sub='99000000-0000-0000-0000-000000000001';
select pg_temp.check('old manager loses moved direct bidder',public.can_view_bidding_member('99000000-0000-0000-0000-000000000004'),false);
set request.jwt.claim.sub='99000000-0000-0000-0000-000000000002';
select pg_temp.check('new manager sees moved direct bidder',public.can_view_bidding_member('99000000-0000-0000-0000-000000000004'),true);
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select public.set_bidding_member('99000000-0000-0000-0000-000000000004','bidder','99000000-0000-0000-0000-000000000003');
set local role authenticated;
set request.jwt.claim.sub='99000000-0000-0000-0000-000000000003';
select pg_temp.check('bidder can switch to reporting through a lead',public.can_view_bidding_member('99000000-0000-0000-0000-000000000004'),true);
rollback;
