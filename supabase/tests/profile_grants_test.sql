-- Run only in the disposable test database, after the shared RLS fixtures.
begin;
reset role;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';

do $$ declare recipient uuid; begin
  foreach recipient in array array[
    '44444444-4444-4444-4444-444444444444'::uuid,
    '55555555-5555-5555-5555-555555555555'::uuid,
    '22222222-2222-2222-2222-222222222222'::uuid
  ] loop
    begin
      insert into public.profile_grants(profile_id,user_id,can_send)
        values('aaaaaaaa-0000-0000-0000-000000000001',recipient,true);
      raise exception 'FAIL non-management whole-profile grant accepted';
    exception when sqlstate 'P0001' then
      if sqlerrm like 'FAIL%' then raise; end if;
    end;
  end loop;
  raise notice 'PASS TL, member and bidder whole-profile grants blocked';
end $$;

insert into auth.users(id,email) values('92000000-0000-0000-0000-000000000001','grant-manager@test.example');
update public.app_users set role='manager' where id='92000000-0000-0000-0000-000000000001';
insert into public.profile_grants(profile_id,user_id,can_send) values
 ('aaaaaaaa-0000-0000-0000-000000000001','92000000-0000-0000-0000-000000000001',true),
 ('aaaaaaaa-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111',true);
select pg_temp.check('manager whole-profile grant works',
  public.has_room_grant('room_ada','92000000-0000-0000-0000-000000000001'),true);
select pg_temp.check('owner whole-profile grant works',
  public.has_room_grant('room_bo','11111111-1111-1111-1111-111111111111'),true);
insert into public.room_grants(room_id,profile_id,user_id,can_send) values
 ('room_bo','aaaaaaaa-0000-0000-0000-000000000002','92000000-0000-0000-0000-000000000001',true);
update public.app_users set role='team_lead' where id='92000000-0000-0000-0000-000000000001';
select pg_temp.check('role change to TL removes whole-profile access',
  public.has_room_grant('room_ada','92000000-0000-0000-0000-000000000001'),false);
select pg_temp.check('role change preserves individual chat access',
  public.has_room_grant('room_bo','92000000-0000-0000-0000-000000000001'),true);
select pg_temp.check('role change records the revoked profile grant',
  (select count(*) from public.activity_log where action='profile.grant_revoked'
    and payload->>'userId'='92000000-0000-0000-0000-000000000001'
    and payload->>'reason'='role_no_longer_eligible'),1::bigint);
set role authenticated;
set request.jwt.claim.sub='92000000-0000-0000-0000-000000000001';
select pg_temp.check('TL cannot see a former profile-only client',
  (select count(*) from public.visible_room_ids() r where r='room_ada'),0::bigint);
select pg_temp.check('TL still sees their explicitly granted client',
  (select count(*) from public.visible_room_ids() r where r='room_bo'),1::bigint);
reset role;
update public.app_users set role='manager',is_active=false where id='92000000-0000-0000-0000-000000000001';
do $$ begin
  insert into public.profile_grants(profile_id,user_id,can_send)
    values('aaaaaaaa-0000-0000-0000-000000000001','92000000-0000-0000-0000-000000000001',true);
  raise exception 'FAIL inactive manager whole-profile grant accepted';
exception when sqlstate 'P0001' then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'PASS inactive manager whole-profile grant blocked';
end $$;
rollback;
