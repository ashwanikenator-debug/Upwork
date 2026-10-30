begin;
reset role;
select pg_temp.check('first reset request allowed',public.reserve_password_recovery(repeat('a',64),repeat('b',64),'request'),true);
select public.reserve_password_recovery(repeat('a',64),repeat('b',64),'request');
select public.reserve_password_recovery(repeat('a',64),repeat('b',64),'request');
select pg_temp.check('fourth reset request is blocked even with a different source',public.reserve_password_recovery(repeat('a',64),repeat('c',64),'request'),false);
select pg_temp.check('redemption budget separate from request budget',public.reserve_password_recovery(repeat('a',64),repeat('b',64),'redeem'),true);
select pg_temp.check('bad fingerprint rejected',public.reserve_password_recovery('email@example.com',repeat('b',64),'request'),false);
set local role authenticated;
select pg_temp.check('reset fingerprints hidden from signed-in users',(select count(*) from public.password_recovery_requests),0::bigint);
do $$ begin
  perform public.reserve_password_recovery(repeat('d',64),repeat('e',64),'request');
  raise exception 'FAIL browser can reserve recovery directly';
exception when insufficient_privilege then raise notice 'PASS browser cannot bypass reset action'; end $$;
reset role;
update public.password_recovery_requests set created_at=now()-interval '2 hours';
select pg_temp.check('reset budget recovers after its window',public.reserve_password_recovery(repeat('a',64),repeat('b',64),'request'),true);
rollback;
