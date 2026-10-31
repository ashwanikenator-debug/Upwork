begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into auth.users(id,email,raw_user_meta_data) values
('9a000000-0000-0000-0000-000000000001','tracker-manager1@test.example','{"workspace":"bidding"}'),
('9a000000-0000-0000-0000-000000000002','tracker-manager2@test.example','{"workspace":"bidding"}'),
('9a000000-0000-0000-0000-000000000003','tracker-bidder1@test.example','{"workspace":"bidding"}'),
('9a000000-0000-0000-0000-000000000004','tracker-bidder2@test.example','{"workspace":"bidding"}');
select public.onboard_bidding_member('9a000000-0000-0000-0000-000000000001','manager',null,null);
select public.onboard_bidding_member('9a000000-0000-0000-0000-000000000002','manager',null,null);
select public.onboard_bidding_member('9a000000-0000-0000-0000-000000000003','bidder','9a000000-0000-0000-0000-000000000001',null);
select public.onboard_bidding_member('9a000000-0000-0000-0000-000000000004','bidder','9a000000-0000-0000-0000-000000000002',null);
select public.assign_bidding_profile('aaaaaaaa-0000-0000-0000-000000000001','9a000000-0000-0000-0000-000000000003',array['9a000000-0000-0000-0000-000000000004']::uuid[]);
set local role authenticated;
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000003';
select pg_temp.check('assigned bidder sees safe profile metadata',jsonb_array_length(public.bidding_tracker_options()->'profiles'),1);
select pg_temp.check('bidding profile assignment does not grant client inbox',(select count(*) from public.up_rooms),0::bigint);
select pg_temp.check('bidding profile assignment does not expose OAuth tokens',(select count(*) from public.upwork_profiles),0::bigint);
select public.save_bidding_record('9b000000-0000-0000-0000-000000000001','{"profileId":"aaaaaaaa-0000-0000-0000-000000000001","handlerId":"9a000000-0000-0000-0000-000000000003","source":"bid","stage":"submitted","title":"Original bid","referenceUrl":"https://www.upwork.com/jobs/~tracker1","clientName":"Client","notes":"Follow up"}',null);
-- Retrying the exact request ID must never create another entry or overwrite it.
select public.save_bidding_record('9b000000-0000-0000-0000-000000000001','{"title":"Uncertain retry"}',null);
select pg_temp.check('retry keeps original record',(select title from public.bidding_records where id='9b000000-0000-0000-0000-000000000001'),'Original bid');
do $$ begin
  perform public.assign_bidding_profile('aaaaaaaa-0000-0000-0000-000000000001',auth.uid(),'{}'::uuid[]);
  raise exception 'FAIL bidder changed profile assignments';
exception when insufficient_privilege then raise notice 'PASS only owners assign profiles'; end $$;
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000004';
select pg_temp.check('enquiry handler cannot read other bidder proposals',(select count(*) from public.bidding_records),0::bigint);
select public.save_bidding_record('9b000000-0000-0000-0000-000000000002','{"profileId":"aaaaaaaa-0000-0000-0000-000000000001","handlerId":"9a000000-0000-0000-0000-000000000004","source":"invitation","stage":"received","title":"Invitation","referenceUrl":"https://www.upwork.com/jobs/~tracker2","clientName":"","notes":""}',null);
select pg_temp.check('handler sees own invitation',(select count(*) from public.bidding_records),1::bigint);
select pg_temp.check('invitation retains different primary bidder',(select primary_bidder_id from public.bidding_records where id='9b000000-0000-0000-0000-000000000002'),'9a000000-0000-0000-0000-000000000003'::uuid);
do $$ begin
  perform public.save_bidding_record('9b000000-0000-0000-0000-000000000003','{"profileId":"aaaaaaaa-0000-0000-0000-000000000001","handlerId":"9a000000-0000-0000-0000-000000000003","source":"bid","stage":"draft","title":"Not mine","referenceUrl":"https://www.upwork.com/jobs/~tracker3"}',null);
  raise exception 'FAIL handler impersonated primary bidder';
exception when insufficient_privilege then raise notice 'PASS handler cannot create other bidder bids'; end $$;
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000002';
select pg_temp.check('handler manager sees invitation only',(select count(*) from public.bidding_records),1::bigint);
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000001';
select pg_temp.check('primary bidder manager sees team records',(select count(*) from public.bidding_records),2::bigint);
select pg_temp.check('downward manager scope does not include other manager',public.can_manage_bidding_person('9a000000-0000-0000-0000-000000000002'),false);
do $$ declare previous timestamptz; payload jsonb; begin
  select updated_at,jsonb_build_object('profileId',profile_id,'handlerId',handler_id,'source',source,'stage','responded','title',title,'referenceUrl',reference_url,'clientName',client_name,'notes','Reviewed by primary manager')
    into previous,payload from public.bidding_records where id='9b000000-0000-0000-0000-000000000002';
  perform public.save_bidding_record('9b000000-0000-0000-0000-000000000002',payload,previous);
  raise notice 'PASS manager can update owned record without changing cross-team handler';
end $$;
do $$ declare previous timestamptz; payload jsonb; begin
  select updated_at,jsonb_build_object('profileId',profile_id,'handlerId',handler_id,'source',source,'stage','responded','title',title,'referenceUrl',reference_url,'clientName',client_name,'notes',notes)
    into previous,payload from public.bidding_records where id='9b000000-0000-0000-0000-000000000001';
  perform public.save_bidding_record('9b000000-0000-0000-0000-000000000001',payload,previous);
  begin
    perform public.save_bidding_record('9b000000-0000-0000-0000-000000000001',payload,previous);
    raise exception 'FAIL stale edit accepted';
  exception when raise_exception then if SQLERRM like 'FAIL%' then raise; end if; end;
  raise notice 'PASS stale concurrent edits rejected';
end $$;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select public.assign_bidding_profile('aaaaaaaa-0000-0000-0000-000000000001','9a000000-0000-0000-0000-000000000004','{}'::uuid[]);
select pg_temp.check('reassignment keeps one current row',(select count(*) from public.bidding_profile_assignments where ends_at is null),1::bigint);
select pg_temp.check('reassignment retains history',(select count(*) from public.bidding_profile_assignments),2::bigint);
select pg_temp.check('old record keeps original attribution',(select primary_bidder_id from public.bidding_records where id='9b000000-0000-0000-0000-000000000001'),'9a000000-0000-0000-0000-000000000003'::uuid);
do $$ begin
  perform public.save_bidding_record('9b000000-0000-0000-0000-000000000004','{"profileId":"aaaaaaaa-0000-0000-0000-000000000001","handlerId":"9a000000-0000-0000-0000-000000000004","source":"bid","stage":"submitted","title":"Duplicate link","referenceUrl":"https://www.upwork.com/jobs/~tracker1"}',null);
  raise exception 'FAIL duplicate record accepted';
exception when unique_violation then raise notice 'PASS duplicate profile-source-link rejected'; end $$;
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000003';
do $$ begin
  perform public.save_bidding_record('9b000000-0000-0000-0000-000000000005','{"profileId":"aaaaaaaa-0000-0000-0000-000000000001","handlerId":"9a000000-0000-0000-0000-000000000003","source":"bid","stage":"draft","title":"Old assignee","referenceUrl":"https://www.upwork.com/jobs/~tracker5"}',null);
  raise exception 'FAIL old assignee created new work';
exception when insufficient_privilege then raise notice 'PASS old assignee loses current assignment'; end $$;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
update public.app_users set is_active=false where id='9a000000-0000-0000-0000-000000000003';
set local role authenticated;
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000003';
select pg_temp.check('inactive bidder has no record visibility',(select count(*) from public.bidding_records),0::bigint);
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
do $$ declare previous timestamptz; payload jsonb; begin
  select updated_at,jsonb_build_object('profileId',profile_id,'handlerId',handler_id,'source',source,'stage','lost','title',title,'referenceUrl',reference_url,'clientName',client_name,'notes','Historic outcome')
    into previous,payload from public.bidding_records where id='9b000000-0000-0000-0000-000000000001';
  perform public.save_bidding_record('9b000000-0000-0000-0000-000000000001',payload,previous);
  raise notice 'PASS owner preserves inactive person historical attribution when updating outcome';
end $$;
set local role anon;
set request.jwt.claim.sub='';
select pg_temp.check('anonymous callers get no bidding profiles',jsonb_array_length(public.bidding_tracker_options()->'profiles'),0);
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select public.assign_bidding_profile('aaaaaaaa-0000-0000-0000-000000000002','9a000000-0000-0000-0000-000000000001','{}'::uuid[]);
set local role authenticated;
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000001';
select public.save_bidding_record('9b000000-0000-0000-0000-000000000009','{"profileId":"aaaaaaaa-0000-0000-0000-000000000002","handlerId":"9a000000-0000-0000-0000-000000000001","source":"bid","stage":"submitted","title":"Manager own bid","referenceUrl":"https://www.upwork.com/jobs/~manager-own"}',null);
select pg_temp.check('manager can be primary bidder',(select primary_bidder_id from public.bidding_records where id='9b000000-0000-0000-0000-000000000009'),auth.uid());
select pg_temp.check('manager bidding attributed to own team',(select manager_at_creation from public.bidding_records where id='9b000000-0000-0000-0000-000000000009'),auth.uid());
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000002';
select pg_temp.check('other manager cannot read manager-owned bid',(select count(*) from public.bidding_records where id='9b000000-0000-0000-0000-000000000009'),0::bigint);
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000004';
select pg_temp.check('bidder cannot read manager-owned bid',(select count(*) from public.bidding_records where id='9b000000-0000-0000-0000-000000000009'),0::bigint);
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select public.set_bidding_profile_username('aaaaaaaa-0000-0000-0000-000000000002','  manual_handle  ');
select pg_temp.check('manual identity saved and trimmed',(select value->>'username' from jsonb_array_elements(public.bidding_tracker_options()->'profiles') where value->>'id'='aaaaaaaa-0000-0000-0000-000000000002'),'manual_handle');
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000001';
select pg_temp.check('assigned manager sees manual identity',(select value->>'username' from jsonb_array_elements(public.bidding_tracker_options()->'profiles') where value->>'id'='aaaaaaaa-0000-0000-0000-000000000002'),'manual_handle');
do $$ begin
 perform public.set_bidding_profile_username('aaaaaaaa-0000-0000-0000-000000000002','unauthorized');
 raise exception 'FAIL manager edited owner metadata';
exception when insufficient_privilege then raise notice 'PASS manager cannot edit manual identity'; end $$;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
do $$ begin
 perform public.set_bidding_profile_username('aaaaaaaa-0000-0000-0000-000000000002',repeat('x',101));
 raise exception 'FAIL oversized identity accepted';
exception when invalid_parameter_value then raise notice 'PASS oversized identity rejected'; end $$;
select public.set_bidding_profile_username('aaaaaaaa-0000-0000-0000-000000000002','');
select pg_temp.check('manual identity can be cleared',(select value->>'username' is null from jsonb_array_elements(public.bidding_tracker_options()->'profiles') where value->>'id'='aaaaaaaa-0000-0000-0000-000000000002'),true);

-- Reports must preserve source attribution and enforce the same row visibility.
select public.save_bidding_record('9b000000-0000-0000-0000-000000000010',jsonb_build_object('profileId','aaaaaaaa-0000-0000-0000-000000000002','handlerId','9a000000-0000-0000-0000-000000000001','source','direct_enquiry','stage','received','title','Inbound enquiry','referenceUrl','https://www.upwork.com/ab/messages?room=direct-test','occurredOn',((now() at time zone 'Asia/Kolkata')::date-1)::text),null);
select public.save_bidding_record('9b000000-0000-0000-0000-000000000011','{"profileId":"aaaaaaaa-0000-0000-0000-000000000002","handlerId":"9a000000-0000-0000-0000-000000000001","source":"bid","stage":"draft","title":"Draft only","referenceUrl":"https://www.upwork.com/jobs/~draft-only"}',null);
do $$ declare today date:=(now() at time zone 'Asia/Kolkata')::date; r jsonb; begin
 r:=public.bidding_activity_report(today-1,today);
 perform pg_temp.check('report counts bids without drafts',(r#>>'{totals,bids}')::int,2);
 perform pg_temp.check('report keeps replied invitation in invitation source',(r#>>'{totals,invitations}')::int,1);
 perform pg_temp.check('report counts one direct enquiry',(r#>>'{totals,direct_messages}')::int,1);
 perform pg_temp.check('report separates drafts',(r#>>'{totals,drafts}')::int,1);
 r:=public.bidding_activity_report(today-1,today-1);
 perform pg_temp.check('report uses activity date not entry timestamp',(r#>>'{totals,total}')::int,1);
 r:=public.bidding_activity_report(today-1,today,'profile','aaaaaaaa-0000-0000-0000-000000000002');
 perform pg_temp.check('profile report filter',(r#>>'{totals,total}')::int,3);
end $$;
do $$ begin
 perform public.save_bidding_record('9b000000-0000-0000-0000-000000000012','{"profileId":"aaaaaaaa-0000-0000-0000-000000000002","handlerId":"9a000000-0000-0000-0000-000000000001","source":"direct_enquiry","stage":"received","title":"Bid reply is not direct","referenceUrl":"https://www.upwork.com/jobs/~manager-own"}',null);
 raise exception 'FAIL bid link counted again as direct enquiry';
exception when unique_violation then raise notice 'PASS source cannot be counted twice for same profile and link'; end $$;
reset role;
update public.bidding_records set stage='offer' where id='9b000000-0000-0000-0000-000000000010';
set local role authenticated;
select pg_temp.check('direct enquiry offer remains in its source',(select (x->>'offers')::int from jsonb_array_elements(public.bidding_activity_report((now() at time zone 'Asia/Kolkata')::date-1,(now() at time zone 'Asia/Kolkata')::date)->'sourceOutcomes') x where x->>'source'='direct_enquiry'),1);
reset role;
update public.bidding_records set stage='won' where id='9b000000-0000-0000-0000-000000000010';
set local role authenticated;
select pg_temp.check('won record is not counted again as a pending offer',(select (x->>'offers')::int+(x->>'wins')::int from jsonb_array_elements(public.bidding_activity_report((now() at time zone 'Asia/Kolkata')::date-1,(now() at time zone 'Asia/Kolkata')::date)->'sourceOutcomes') x where x->>'source'='direct_enquiry'),1);
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000002';
do $$ declare today date:=(now() at time zone 'Asia/Kolkata')::date; r jsonb; begin
 r:=public.bidding_activity_report(today-1,today);
 perform pg_temp.check('person activity detail respects row visibility',jsonb_array_length(r->'items'),1);
 perform pg_temp.check('other manager report limited to handled invitation',(r#>>'{totals,total}')::int,1);
 r:=public.bidding_activity_report(today-1,today,'manager','aaaaaaaa-0000-0000-0000-000000000002');
 perform pg_temp.check('forged profile filter cannot expose other team',(r#>>'{totals,total}')::int,0);
end $$;
set request.jwt.claim.sub='9a000000-0000-0000-0000-000000000003';
select pg_temp.check('inactive user report empty',(public.bidding_activity_report((now() at time zone 'Asia/Kolkata')::date-1,(now() at time zone 'Asia/Kolkata')::date)#>>'{totals,total}')::int,0);
rollback;
