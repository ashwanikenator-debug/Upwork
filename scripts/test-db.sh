#!/usr/bin/env bash
# Apply the migrations to a throwaway Postgres and run the behavioural tests.
#
#   ./scripts/test-db.sh
#
# Supabase provides no local-free way to test RLS, so this stands up plain
# Postgres plus a minimal `auth` shim (auth.users, auth.uid(), the authenticated
# and service_role roles) and mimics Supabase's default grants.
set -euo pipefail

CONTAINER=upwork-portal-test-db
IMAGE=postgres:16-alpine
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cleanup() { docker rm -f "$CONTAINER" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup

echo "→ starting $IMAGE"
docker run -d --name "$CONTAINER" -e POSTGRES_PASSWORD=pw "$IMAGE" >/dev/null
# pg_isready reports the server is up during init, before it reliably accepts
# connections — so waiting on it alone made 0001 fail intermittently on a cold
# machine. Wait for a query to actually succeed instead.
ready=""
for _ in $(seq 1 90); do
  # The init-time temporary server also answers queries, then shuts down. Wait
  # for init completion before testing the final server, not that temporary one.
  if docker logs "$CONTAINER" 2>&1 | grep -q 'PostgreSQL init process complete' &&
     docker exec "$CONTAINER" psql -U postgres -tAc 'select 1' >/dev/null 2>&1; then
    ready=yes
    break
  fi
  sleep 1
done
if [[ -z "$ready" ]]; then
  echo "!! postgres never accepted a connection" >&2
  docker logs --tail 30 "$CONTAINER" >&2
  exit 1
fi

psql_run() { docker exec -i "$CONTAINER" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }

echo "→ installing Supabase auth shim"
psql_run <<'SQL'
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb
);
create or replace function auth.uid() returns uuid language sql stable as $fn$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$fn$;
create role authenticated;
create role service_role;
-- anon exists on the real deployment (deploy/01-roles.sql) and is what an
-- unauthenticated PostgREST request runs as. Without it here, the test suite
-- could not check what the public internet can read — which is exactly the gap
-- that let four views leak until 0020.
create role anon;
SQL

# Applied TWICE, on purpose.
#
# deploy.sh replays every migration on every deploy, so the chain has to be
# re-runnable — and it silently was not. 0025 appended a column to a view that
# 0013 recreates, CREATE OR REPLACE VIEW cannot drop a column, and from then on
# every deploy died at 0013. Everything after it stopped being applied, including
# the migration that closes five views to anonymous readers. The deploy reported
# failure, but nothing here would have caught it.
#
# A second pass turns that class of bug into a failing test on the first run.
for pass in 1 2; do
  echo "→ applying migrations (pass $pass)"
  for f in "$ROOT"/supabase/migrations/*.sql; do
    docker cp "$f" "$CONTAINER:/tmp/m.sql" >/dev/null
    if ! docker exec "$CONTAINER" psql -U postgres -q -v ON_ERROR_STOP=1 -f /tmp/m.sql >/dev/null; then
      echo "!! $(basename "$f") failed on pass $pass — migrations must be re-runnable" >&2
      exit 1
    fi
    [[ $pass -eq 1 ]] && echo "   applied $(basename "$f")"
  done

done

echo "→ granting like Supabase does"
psql_run <<'SQL'
grant usage on schema public, auth to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant execute on all functions in schema public to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
SQL

echo "→ running tests"
docker cp "$ROOT/supabase/tests/rls_test.sql" "$CONTAINER:/tmp/t.sql" >/dev/null
docker cp "$ROOT/supabase/tests/notifications_test.sql" "$CONTAINER:/tmp/n.sql" >/dev/null
docker cp "$ROOT/supabase/tests/profile_report_test.sql" "$CONTAINER:/tmp/report.sql" >/dev/null
docker cp "$ROOT/supabase/tests/billing_test.sql" "$CONTAINER:/tmp/billing.sql" >/dev/null
docker cp "$ROOT/supabase/tests/profile_grants_test.sql" "$CONTAINER:/tmp/profile-grants.sql" >/dev/null
docker cp "$ROOT/supabase/tests/chat_delegation_test.sql" "$CONTAINER:/tmp/chat-delegation.sql" >/dev/null
docker cp "$ROOT/supabase/tests/chat_observers_test.sql" "$CONTAINER:/tmp/chat-observers.sql" >/dev/null
docker cp "$ROOT/supabase/tests/message_alerts_test.sql" "$CONTAINER:/tmp/message-alerts.sql" >/dev/null
docker cp "$ROOT/supabase/tests/bidding_test.sql" "$CONTAINER:/tmp/bidding.sql" >/dev/null
docker cp "$ROOT/supabase/tests/owner_inbox_test.sql" "$CONTAINER:/tmp/owner-inbox.sql" >/dev/null

docker cp "$ROOT/supabase/tests/bidding_onboarding_test.sql" "$CONTAINER:/tmp/bidding-onboarding.sql" >/dev/null

docker cp "$ROOT/supabase/tests/direct_bidding_test.sql" "$CONTAINER:/tmp/direct-bidding.sql" >/dev/null

docker cp "$ROOT/supabase/tests/password_recovery_test.sql" "$CONTAINER:/tmp/password-recovery.sql" >/dev/null
docker cp "$ROOT/supabase/tests/bidding_records_test.sql" "$CONTAINER:/tmp/bidding-records.sql" >/dev/null

docker cp "$ROOT/supabase/tests/bidding_connections_test.sql" "$CONTAINER:/tmp/bidding-connections.sql" >/dev/null
docker cp "$ROOT/supabase/tests/bidding_import_test.sql" "$CONTAINER:/tmp/bidding-import.sql" >/dev/null

docker cp "$ROOT/supabase/tests/keyword_rankings_test.sql" "$CONTAINER:/tmp/keyword-rankings.sql" >/dev/null

docker cp "$ROOT/supabase/tests/bidding_member_status_test.sql" "$CONTAINER:/tmp/bidding-member-status.sql" >/dev/null

docker cp "$ROOT/supabase/tests/profile_keywords_test.sql" "$CONTAINER:/tmp/profile-keywords.sql" >/dev/null

docker cp "$ROOT/supabase/tests/manager_profile_keywords_test.sql" "$CONTAINER:/tmp/manager-profile-keywords.sql" >/dev/null

docker cp "$ROOT/supabase/tests/draft_attachments_test.sql" "$CONTAINER:/tmp/draft-attachments.sql" >/dev/null

docker cp "$ROOT/supabase/tests/visibility_refresh_test.sql" "$CONTAINER:/tmp/visibility-refresh.sql" >/dev/null

docker cp "$ROOT/supabase/tests/top_five_comparisons_test.sql" "$CONTAINER:/tmp/top-five.sql" >/dev/null

docker cp "$ROOT/supabase/tests/profile_keyword_priority_test.sql" "$CONTAINER:/tmp/keyword-priority.sql" >/dev/null

docker cp "$ROOT/supabase/tests/weekly_ranking_cache_test.sql" "$CONTAINER:/tmp/weekly-ranking-cache.sql" >/dev/null

docker cp "$ROOT/supabase/tests/ranking_retry_queue_test.sql" "$CONTAINER:/tmp/ranking-retry-queue.sql" >/dev/null

docker cp "$ROOT/supabase/tests/settle_cached_rankings_test.sql" "$CONTAINER:/tmp/settle-cached-rankings.sql" >/dev/null
docker cp "$ROOT/supabase/tests/bidding_automations_test.sql" "$CONTAINER:/tmp/bidding-automations.sql" >/dev/null
docker cp "$ROOT/supabase/tests/automatic_first_rankings_test.sql" "$CONTAINER:/tmp/automatic-first-rankings.sql" >/dev/null

docker cp "$ROOT/supabase/tests/secure_uploads_test.sql" "$CONTAINER:/tmp/secure-uploads.sql" >/dev/null

docker cp "$ROOT/supabase/tests/room_contract_status_test.sql" "$CONTAINER:/tmp/room-contract-status.sql" >/dev/null

docker cp "$ROOT/supabase/tests/bidding_saved_facts_test.sql" "$CONTAINER:/tmp/bidding-saved-facts.sql" >/dev/null

docker cp "$ROOT/supabase/tests/bidding_report_schedule_test.sql" "$CONTAINER:/tmp/bidding-report-schedule.sql" >/dev/null

# Run ONCE and keep the status.
#
# This used to run the suite a second time purely to get an exit code, which was
# wrong twice over: the file seeds rows, so the second execution hit duplicate
# keys and assertions like "manager sees every profile" failed against data the
# first run had already inserted — and `set -e` then killed the script AFTER it
# had printed "All checks passed". So the command exited non-zero while claiming
# success, which is the worst possible combination and hid real failures behind
# a green-looking log.
set +e
docker exec "$CONTAINER" psql -U postgres -q -f /tmp/t.sql -f /tmp/n.sql -f /tmp/report.sql -f /tmp/billing.sql -f /tmp/profile-grants.sql -f /tmp/chat-delegation.sql -f /tmp/chat-observers.sql -f /tmp/message-alerts.sql -f /tmp/bidding.sql -f /tmp/owner-inbox.sql -f /tmp/bidding-onboarding.sql -f /tmp/direct-bidding.sql -f /tmp/password-recovery.sql -f /tmp/bidding-records.sql -f /tmp/bidding-connections.sql -f /tmp/bidding-import.sql -f /tmp/keyword-rankings.sql -f /tmp/bidding-member-status.sql -f /tmp/profile-keywords.sql -f /tmp/manager-profile-keywords.sql -f /tmp/draft-attachments.sql -f /tmp/visibility-refresh.sql -f /tmp/top-five.sql -f /tmp/keyword-priority.sql -f /tmp/weekly-ranking-cache.sql -f /tmp/ranking-retry-queue.sql -f /tmp/settle-cached-rankings.sql -f /tmp/automatic-first-rankings.sql -f /tmp/bidding-automations.sql -f /tmp/secure-uploads.sql -f /tmp/room-contract-status.sql -f /tmp/bidding-saved-facts.sql -f /tmp/bidding-report-schedule.sql > /tmp/rls_out.log 2>&1
status=$?
set -e

grep -E "PASS|FAIL|ERROR|All checks" /tmp/rls_out.log || true

if [[ $status -ne 0 ]] || grep -qE "^psql.*(ERROR|FAIL)" /tmp/rls_out.log; then
  echo >&2
  echo "!! schema verification FAILED (psql exit $status)" >&2
  exit 1
fi

echo "✓ schema verified"
