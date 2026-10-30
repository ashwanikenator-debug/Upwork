"""Import minimal contract facts into the CRM, never other application databases."""
import json,subprocess,sys,datetime
source=json.load(open(sys.argv[1],encoding='utf-8'))
day=lambda s:(datetime.datetime.fromisoformat(s.replace('Z','+00:00'))+datetime.timedelta(minutes=330)).date().isoformat()
payload={'contracts':[], 'coverage':[]}
for p in source['profiles']:
    payload['coverage'].append(dict(profile_id=p['id'],period_start=day(source['from']),period_end=day(source['to']),complete=p['complete'],issues=p['issues'],fetched_at=source['to']))
    for c in p['contracts']:
        payload['contracts'].append(dict(profile_id=p['id'],contract_id=c['id'],started_at=c['at'],job_id=c.get('jobId'),title=c.get('title'),status=c.get('status'),fetched_at=source['to']))
sql=r"""
\set ON_ERROR_STOP on
begin;
select pg_advisory_xact_lock(hashtext('bidding-contract-import'));
create temp table payload(data jsonb) on commit drop;
copy payload(data) from stdin;
"""
sql+=json.dumps(payload,ensure_ascii=True).replace('\\','\\\\')+'\n\\.\n'
sql+=r"""
insert into public.bidding_contracts as old
select n.* from payload p,jsonb_populate_recordset(null::public.bidding_contracts,p.data->'contracts') n
on conflict(profile_id,contract_id) do update set
 started_at=excluded.started_at,job_id=coalesce(excluded.job_id,old.job_id),
 title=excluded.title,status=excluded.status,fetched_at=excluded.fetched_at;
-- Unique source identity only. Never infer source from title, client name or current assignee.
update public.bidding_contracts c set entity_key=(
 select case when count(*)=1 then min(i.entity_key) end from public.bidding_upwork_items i
 where i.profile_id=c.profile_id and (
  (i.source_kind='proposal' and c.job_id is not null and regexp_replace(i.job_id,'^~02','')=regexp_replace(c.job_id,'^~02',''))
  or (i.source_kind='direct_message' and exists(select 1 from public.up_rooms r where r.room_id=i.room_id and r.contract_id=c.contract_id))
 )) where c.entity_key is null;
insert into public.bidding_contract_coverage
select n.* from payload p,jsonb_populate_recordset(null::public.bidding_contract_coverage,p.data->'coverage') n
on conflict(profile_id,period_start,period_end) do update set complete=excluded.complete,issues=excluded.issues,fetched_at=excluded.fetched_at;
commit;
select count(distinct contract_id) projects,count(*) filter(where entity_key is not null) matched from public.bidding_contracts;
"""
r=subprocess.run(['docker','exec','-i','upwork-postgres','psql','-U','postgres','-d','postgres','-q','-v','ON_ERROR_STOP=1','-f','-'],input=sql,text=True,capture_output=True)
if r.returncode:raise SystemExit('Contract import failed and rolled back; inspect privately.')
print(r.stdout.strip())
