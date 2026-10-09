# Billing dashboard

Apply migration 0048 before deploying the application. `/billing` is the section
landing page and `/billing/weekly` is the first module. Billing permissions are
independent of Profile Report permissions: active owners/managers have access;
managers may grant their reporting TLs/members all-profile billing access. Owners
may grant any active TL/member. A manager-issued grant stops authorizing access
when the recipient leaves that manager's reporting team or the grantor becomes
inactive/loses their role. Grants and recommendations are audited. Chat permissions
are unchanged. The responsible TL can recommend hours from Team execution without
receiving all-profile billing access.

Dates use Upwork's UTC Monday–Sunday billing week. Current status, assignee and
weekly payment terms remain explicitly current, even in a historical hours view.
The current and prior weeks sync automatically, up to four profile-days per worker tick.
Migration 0053 adds server-only operational retry metadata. Failed days cool down
for an hour; truncated responses for six hours, instead of starving every other day. At most four reporting
reads per day (initial + three partition reads) use the existing shared limiter.
Complete cache entries survive an unsuccessful refresh until their original TTL.
Fresh days are reused. Today refreshes hourly; completed dates refresh twice daily.
The selected week queues automatically from the authorized billing view (one queue
touch per hour), which refreshes local data every 30 seconds while visible.
The dashboard renders 25 projects at a time, with 10/25/50 sizes, coverage filters,
daily/summary layouts and sticky headings/client names. Partial observed hours are
marked ≥ and excluded from totals, gaps and zero-hour alerts.
Known upstream limitation: MCP timesheets is capped at ten rows and exposes no
cursor. Filtered responses may preserve hasNextPage and omit edges for zero-count
pages. Never discard that flag or interpret a truncated empty page as zero. A
direct GraphQL diagnostic with the current token returned HTTP 403; no bypass is
implemented. Profiles/days needing further upstream pages remain labelled partial.
Load week queues an older week for the same budget-limited worker. The four most
recent requested weeks are eligible for 24 hours. Daily data stays in the existing
24-hour response cache; opening a historical week does not imply permanent local
storage or successful backfill. Unknown/incomplete cells are never zeros. No API
responses or time-report rows are added to backups.

Minimal limit-change audit events record the previous/next observed value and
detection time, like other portal change observations. They contain no raw response.
The baseline is not proof of earlier history. Historical comparisons use the last
observed limit by week end and are labelled as observations, not exact effective
terms. Exact Upwork actor/change timestamp is unavailable. Back up these events,
recommendations, billing access and requested windows with other operational data.

TL recommendations are append-only, current-week, responsible-TL-only, and do not
change Upwork terms or execution capacity. Values above the Upwork limit are a red
flag, not authorization to bill beyond the client limit. A retry with identical
values does not create another audit event.

Recurring weekly amounts may coexist with hourly billing and are not proof of
payment. Recurring-payment contracts are excluded from ordinary zero-hours alerts.
Actual payment/receipt status is not exposed by this integration.

Lifetime/milestone details are a user-initiated read with a five-minute cooldown.
The time-report endpoint caps rows; an incomplete all-time response queues a
date-range splitting job, one bounded read per worker tick. No partial total is
published; a single-day response that remains truncated fails visibly. Jobs and
partial sums expire within 24 hours. Milestone payment
amounts are source values, never inferred from status. Detail cache expires after
24 hours and is excluded from backups. No client messages, charges or contract
changes are made by the billing dashboard.
