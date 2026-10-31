"""Persist derived per-proposal costs into the named CRM, without touching source facts."""
import json,subprocess,sys
payload=json.load(open(sys.argv[1],encoding='utf-8'))
if set(payload)!={'items'}:raise ValueError('Expected normalized proposal costs')
sql=r'''
\set ON_ERROR_STOP on
begin;
select pg_advisory_xact_lock(hashtext('bidding-connects-import'));
create temp table proposal_cost_payload(data jsonb) on commit drop;
copy proposal_cost_payload(data) from stdin;
'''
sql+=json.dumps(payload,ensure_ascii=True).replace('\\','\\\\')+'\n\\.\n'
sql+=r'''
insert into public.bidding_proposal_connects
select n.* from proposal_cost_payload p,jsonb_populate_recordset(null::public.bidding_proposal_connects,p.data->'items') n
join public.bidding_upwork_items i using(profile_id,entity_key)
where i.source_kind='proposal'
on conflict(profile_id,entity_key) do update set
spent_min=excluded.spent_min,spent_max=excluded.spent_max,application_min=excluded.application_min,application_max=excluded.application_max,issues=excluded.issues,fetched_at=excluded.fetched_at;
commit;
select count(*) as proposals_with_recorded_cost from public.bidding_proposal_connects;
'''
r=subprocess.run(['docker','exec','-i','upwork-postgres','psql','-U','postgres','-d','postgres','-q','-v','ON_ERROR_STOP=1','-f','-'],input=sql,text=True,capture_output=True)
if r.returncode:raise SystemExit('Proposal costs were not saved. Transaction rolled back; inspect privately.')
print(r.stdout.strip())
