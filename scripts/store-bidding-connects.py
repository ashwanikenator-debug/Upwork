"""Atomically upsert a normalized Connects snapshot into the named CRM only."""
import json
import subprocess
import sys
payload=json.load(open(sys.argv[1],encoding='utf-8'))
if set(payload)!={'daily','coverage'}: raise ValueError('Expected normalized Connects snapshot')
sql=r"""
\set ON_ERROR_STOP on
begin;
select pg_advisory_xact_lock(hashtext('bidding-connects-import'));
create temp table import_connects(data jsonb) on commit drop;
copy import_connects(data) from stdin;
"""
sql+=json.dumps(payload,ensure_ascii=True).replace('\\','\\\\')+'\n\\.\n'
sql+=r"""
insert into public.bidding_connects_daily
select n.* from import_connects p,jsonb_populate_recordset(null::public.bidding_connects_daily,p.data->'daily') n
on conflict(profile_id,day) do update set spent_min=excluded.spent_min,spent_max=excluded.spent_max,returned_min=excluded.returned_min,returned_max=excluded.returned_max;
insert into public.bidding_connects_coverage
select n.* from import_connects p,jsonb_populate_recordset(null::public.bidding_connects_coverage,p.data->'coverage') n
on conflict(profile_id,period_start,period_end) do update set complete=excluded.complete,issues=excluded.issues,fetched_at=excluded.fetched_at,through_at=excluded.through_at;
commit;
select sum(spent_min) spent_min,sum(spent_max) spent_max,sum(returned_min) returned_min,sum(returned_max) returned_max from public.bidding_connects_daily;
"""
r=subprocess.run(['docker','exec','-i','upwork-postgres','psql','-U','postgres','-d','postgres','-q','-v','ON_ERROR_STOP=1','-f','-'],input=sql,text=True,capture_output=True)
if r.returncode: raise SystemExit('Connects import failed and rolled back. Inspect privately.')
print(r.stdout.strip())
