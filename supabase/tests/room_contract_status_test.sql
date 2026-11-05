begin;
reset role;
insert into public.up_rooms(room_id,org_uid,contract_id) values
 ('status_missing','status-org','status-contract'),
 ('status_wrong_org','different-org','status-contract');
insert into public.up_rooms(room_id,org_uid,contract_id,contract_status) values
 ('status_explicit','status-org','status-contract','ENDED');
insert into public.up_contracts(contract_id,org_uid,title,status) values
 ('status-contract','status-org','Status test',' active ');
select pg_temp.check('room with missing status inherits exact cached contract',(select contract_status from public.up_rooms where room_id='status_missing'),'ACTIVE');
select pg_temp.check('inferred status records its source',(select contract_status_inferred from public.up_rooms where room_id='status_missing'),true);
select pg_temp.check('explicit ended room stays ended',(select contract_status from public.up_rooms where room_id='status_explicit'),'ENDED');
select pg_temp.check('another organisation cannot supply room status',(select contract_status is null from public.up_rooms where room_id='status_wrong_org'),true);
update public.up_contracts set status='PAUSED' where contract_id='status-contract';
select pg_temp.check('inferred status follows later contract refresh',(select contract_status from public.up_rooms where room_id='status_missing'),'PAUSED');
update public.up_rooms set contract_status='ACTIVE',contract_status_inferred=false where room_id='status_missing';
update public.up_contracts set status='ENDED' where contract_id='status-contract';
select pg_temp.check('explicit room status takes precedence over cached contract',(select contract_status from public.up_rooms where room_id='status_missing'),'ACTIVE');
insert into public.up_rooms(room_id,org_uid,contract_id) values('status_later','status-org','status-contract');
select pg_temp.check('new room can use a contract already saved',(select contract_status from public.up_rooms where room_id='status_later'),'ENDED');
update public.up_rooms set contract_id='status-unknown' where room_id='status_later';
select pg_temp.check('relinked room does not retain the old contract status',(select contract_status is null from public.up_rooms where room_id='status_later'),true);
insert into public.up_contracts(contract_id,org_uid,title,status) values('status-unknown','status-org','Later contract','ACTIVE');
select pg_temp.check('later contract arrival fills the room status',(select contract_status from public.up_rooms where room_id='status_later'),'ACTIVE');
rollback;
