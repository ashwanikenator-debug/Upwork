begin;
reset role;
select pg_temp.check('report query defaults to daily at 6 am India time',(select enabled and cadence='daily' and local_time='06:00' from bidding_automations where key='report_facts'),true);
select count(*) as before_jobs from bidding_visibility_jobs \gset
select count(*) as before_report_runs from bidding_automation_runs where automation_key='report_facts' \gset
update bidding_automations set next_run_at=now()-interval '1 minute' where key='report_facts';
set local role service_role;
select pg_temp.check('due offline report query runs once',run_due_bidding_report(),1);
select pg_temp.check('a second tick does not duplicate the daily cycle',run_due_bidding_report(),0);
reset role;
select pg_temp.check('daily report creates no visibility or Upwork jobs',(select count(*) from bidding_visibility_jobs),:'before_jobs'::bigint);
select pg_temp.check('one report cycle is saved',(select count(*) from bidding_automation_runs where automation_key='report_facts'),:'before_report_runs'::bigint+1);
select pg_temp.check('successful run has a finished time',(select succeeded and finished_at is not null from bidding_automation_runs where automation_key='report_facts' order by queued_at desc limit 1),true);
select pg_temp.check('next run retains the configured India time',(select (next_run_at at time zone 'Asia/Kolkata')::time from bidding_automations where key='report_facts'),'06:00'::time);
select revision as report_revision from bidding_automations where key='report_facts' \gset
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
set local role authenticated;
select pg_temp.check('owner dashboard shows report completion',(select (r->>'complete')::int from jsonb_array_elements(bidding_automation_dashboard()->'runs') r where r->>'automation_key'='report_facts' limit 1),1);
select public.save_bidding_automation('report_facts',true,'3_days','07:15',:'report_revision');
do $$ begin
 perform run_due_bidding_report();raise exception 'FAIL browser ran daily report';
exception when insufficient_privilege then raise notice 'PASS browser cannot execute daily report runner';end $$;
reset role;
select pg_temp.check('report cadence and time are owner configurable',(select cadence='3_days' and local_time='07:15' and (next_run_at at time zone 'Asia/Kolkata')::time='07:15' from bidding_automations where key='report_facts'),true);
select revision as report_revision from bidding_automations where key='report_facts' \gset
set local role authenticated;
select public.save_bidding_automation('report_facts',false,'3_days','07:15',:'report_revision');
reset role;
update bidding_automations set next_run_at=now()-interval '1 minute' where key='report_facts';
select count(*) as retained_items from bidding_upwork_items \gset
set local role service_role;
select pg_temp.check('off prevents scheduled report execution',run_due_bidding_report(),0);
reset role;
select pg_temp.check('turning report query off retains saved facts',(select count(*) from bidding_upwork_items),:'retained_items'::bigint);

-- A transient storage failure records a bounded retry and never loses facts.
create or replace function public.refresh_bidding_saved_facts() returns jsonb
language plpgsql security definer set search_path=public as $$begin raise exception 'Simulated storage error';end $$;
update bidding_automations set enabled=true,next_run_at=now()-interval '2 minutes' where key='report_facts';
set local role service_role;
select pg_temp.check('failed report update is recorded without failing inbox tick',run_due_bidding_report(),1);
select pg_temp.check('failure does not cause a tight retry loop',run_due_bidding_report(),0);
reset role;
select pg_temp.check('failure schedules one 15 minute retry',(select next_run_at=now()+interval '15 minutes' from bidding_automations where key='report_facts'),true);
select pg_temp.check('failed daily query preserves existing facts',(select count(*) from bidding_upwork_items),:'retained_items'::bigint);
rollback;
