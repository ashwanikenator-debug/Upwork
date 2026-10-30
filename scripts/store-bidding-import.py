"""Store a normalized private backfill in the existing CRM, atomically.

Usage: python3 scripts/store-bidding-import.py /private/normalized.json
Runs only against the explicitly named Upwork CRM database container. Does not
change assignments, OAuth connections, users, chat data or any other database.
Values travel over stdin, never interpolated SQL or command-line arguments.
"""
import json
import subprocess
import sys

payload = json.load(open(sys.argv[1], encoding='utf-8'))
if set(payload) != {'items', 'coverage'}:
    raise ValueError('Expected a normalized import')
sql = r"""
\set ON_ERROR_STOP on
begin;
select pg_advisory_xact_lock(hashtext('bidding-upwork-import'));
create temp table import_payload (data jsonb) on commit drop;
copy import_payload(data) from stdin;
"""
# PostgreSQL COPY text encoding; there is exactly one JSON row and no SQL
# assembled from job titles, messages, URLs or other upstream content.
encoded = json.dumps(payload, ensure_ascii=True).replace('\\', '\\\\')
sql += encoded + '\n\\.\n'
sql += r"""
insert into public.bidding_upwork_items as old
select n.* from import_payload p,
jsonb_populate_recordset(null::public.bidding_upwork_items,p.data->'items') n
on conflict(profile_id,entity_key) do update set
 title=excluded.title,reference_url=coalesce(excluded.reference_url,old.reference_url),
 upstream_status=excluded.upstream_status,fetched_at=excluded.fetched_at,
 source=case when old.source_verified then old.source else excluded.source end,
 source_verified=old.source_verified or excluded.source_verified,
 source_evidence=case when old.source_verified then old.source_evidence else excluded.source_evidence end,
 room_id=coalesce(excluded.room_id,old.room_id),
 occurred_at=coalesce(old.occurred_at,excluded.occurred_at),
 date_basis=case when old.occurred_at is not null then old.date_basis else excluded.date_basis end;
insert into public.bidding_import_coverage
select n.* from import_payload p,
jsonb_populate_recordset(null::public.bidding_import_coverage,p.data->'coverage') n
on conflict(profile_id,period_start,period_end) do update set
 fetched_at=excluded.fetched_at,proposals_complete=excluded.proposals_complete,
 invitations_complete=excluded.invitations_complete,direct_complete=excluded.direct_complete,issues=excluded.issues;
commit;
select source,count(*) filter(where occurred_at is not null) dated,
count(*) filter(where occurred_at is null) undated
from public.bidding_upwork_items group by source order by source;
"""
result = subprocess.run(
    ['docker','exec','-i','upwork-postgres','psql','-U','postgres','-d','postgres','-q','-v','ON_ERROR_STOP=1','-f','-'],
    input=sql,text=True,capture_output=True,
)
if result.returncode:
    # Postgres errors may quote input; never print upstream values to logs.
    raise SystemExit('Import transaction failed and rolled back. Inspect privately.')
print(result.stdout.strip())
