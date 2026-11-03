# Profile visibility

Owner-only management dashboard: `/bidding/rankings`, linked from Bidding.

- The default By profile view counts distinct keywords with observed organic matches per profile, with paid matches and incomplete check coverage separate. Counts and the detail panel share the same account-scoped observation selection. By keyword remains available for detailed comparison and running checks.
- Nine initial SEO keywords; additional keywords can be added. Hover over a profile name or position for all saved keyword positions, or click/tap to keep the panel open. Escape/Close restores focus. The panel uses the selected search account and distinguishes untested, failed and partial checks; it makes no additional Upwork requests.
- One fixed connected search account per comparison. Worldwide freelancer search, no extra filters, first 100 result slots, 25 per page. Organic positions exclude paid slots. Paid positions retain their original result slot. Compare only complete observations for the same keyword/account. Failed or partial attempts never replace a previous complete observation.
- Job demand is a separate metric: title matching, newest first, at most 40 results; count unique job IDs by published timestamp in the preceding seven complete IST days. Partial counts are lower bounds. Keyword rows overlap and must not be added. No client search-volume claim.
- Changes and repeated declines are review signals, not causes or guarantees of business outcomes. Not-found is bounded to checked results, never rank 101 or a reason to stop bidding.
- Staff-recorded feedback below 4.5 is shown for management review. Complete automatic public-feedback monitoring is unavailable: the sampled Upwork profile history only exposes limited contracts. Absence is not positive feedback evidence.

## Safety and operations

`0071_keyword_rankings.sql` adds three independent tables. Active owners reserve a run atomically with a global lock, one in-flight check, 30-second cooldown, 15/hour and 60/day budgets. Each run makes at most four searches, paced five seconds apart. Search calls do not retry automatically, and the check has a 45-second upstream deadline. Existing client/messaging permissions are unchanged. Browser callers cannot write observations; the server-only finish function saves results and run status in one transaction.

Only own-profile derived positions and aggregate job counts are retained, not competitor profiles, job descriptions or tokens. Existing Upwork gates still apply. Current published MCP search limits: 15/minute, 150/hour, 750/day, per user (https://support.upwork.com/hc/en-us/articles/56577997707923-Rate-limits-for-Upwork-MCP).

Checks are on demand. Daily monitoring must use the same controls and account, skip already checked keywords, and report incomplete coverage. No Upwork profile edits or proposals are submitted by this feature.

## Validation

- `src/lib/keyword-rankings.test.ts`: organic/paid distinction, bounded absence, missing identity, strict published-date windows and deduplication.
- `supabase/tests/keyword_rankings_test.sql`: owner-only reads/checks, overlap/cooldown, server-only writes, inactive and anonymous exclusion.
- Full isolated migration suite applies migrations twice.


### Profile focus and individual comparison

Each profile-keyword selection stores its own `priority` (`primary` or `secondary`). Existing and new targets default to Secondary until a manager/owner selects the main services. Add/Edit can select up to three Primary keywords per profile; the database RPC serializes writes and enforces the cap. Renaming retains priority unless explicitly changed, preserves the original shared search identity/history, and does not change another profile's selection. The same active-owner/current-bidding-manager gate applies; bidders retain read-only reviews.

The profile review labels Primary (main services) and Secondary (supporting services) and sorts Primary first. The top-five comparison lets reviewers choose a competitor, see both saved titles immediately, and expand all available sections side by side. Advice prioritizes the profile's chosen Primary services, differentiates unavailable content from phrase absence, and asks for relevant work evidence. Secondary phrases are not all recommended for the title. Repetition does not improve the review action or establish a ranking cause. Selecting a competitor or changing priority uses saved CRM data and does not request an Upwork search.

Common-skill cards explicitly count phrases in competitors' Skills sections only. Each card identifies the matching sections in your saved profile and expands to the matching competitor links and actual skill tags. Missing own content stays unknown. These cards use existing saved snapshots without extra database or Upwork requests.

Individual comparison title cards and expanded table headers show both observed organic ranks. Your rank is joined to the exact benchmark search run, never a newer/different keyword or reference account. Partial absence remains unknown; checked timestamps, content snapshot dates and competitor seven-day reuse date are visible. This display uses the existing saved observations and cache, with no extra fetch or schedule change.


### Seven-day ranking reuse

Migration 0084 reuses a finished complete/partial ranking run with verified checked results for the exact keyword and reference account for seven days. The default check action returns the saved run before loading OAuth or calling Upwork. Scheduled worker jobs mark cache hits complete without fetching or creating another run. Failed/empty searches are not accepted as cached observations; prior successful data remains stored. Job-demand checks are unchanged.

`Fetch latest content & rankings` marks its batch `force_refresh=true`, explicitly bypassing ranking freshness while retaining the existing running-job exclusion, cooldown, daily/hourly budgets and pending-request deduplication. Ordinary checks, page refresh, changing Primary/Secondary focus and comparison navigation do not bypass this cache. The existing seven-day competitor-content cache is unchanged.

Dashboard reference-account selection is URL-backed and defaults deterministically to a connected account rather than the account of the most recently finished background run. Detail-page Back links preserve that reference. Ranking rows show their original checked date and reuse date; data is not deleted at expiry. Scheduled ranking tasks request fresh observations at their saved frequency; normal checks and automatic first checks reuse valid observations.


### Saved-report loading and checked-keyword summary

Ranking dashboard reads are scoped to the selected reference account before fetching history/results. Feedback, options, target lists and keyword catalogue load concurrently. Result-history ID batches have a maximum of three concurrent reads, retain all pages, deduplicate IDs and fail the report on any batch error. Profile detail keeps its authorization gate and profile-bound service reads, but loads independent saved content, run metadata, queue and comparison requests concurrently. The context/time index supports newest saved runs for one account. Hovering over profiles reuses memoized visibility calculations. No Upwork fetch, OAuth load, refresh job or permission change is added by these read optimizations.

The summary now says how many unique keywords have a saved completed or nonempty partial check in the last seven days for this account, with tracked/complete/partial/not-checked counts underneath. A zero-result completed search still counts as checked; failed, running, stale and other-account attempts do not create checked counts. A later failure does not erase a saved checked observation.

Read-only internal REST benchmark on 2 Nov 2026, three alternating repetitions: all-account loading read 50 runs / 631 results with 4 requests and 151,133 response bytes; selected-account loading read 17 runs / 210 results with 2 requests and 50,550 bytes. Median database-loading sample was 19.0 ms vs 10.5 ms. These are scoped server data-loading measurements using the existing internal database endpoint, not full browser page-load times; live data and network conditions vary. No Upwork endpoint was used in this benchmark.

### Automatic ranking retry and accurate attempt accounting

Migration 0086 makes normal keyword checks durable priority requests. Repeated requests reuse a pending job; valid seven-day results return immediately without queueing or loading Upwork credentials. A narrow keyword request cannot absorb a full-profile Fetch latest request. The existing worker performs the search after the response or on a sync tick, under the same global lease, cooldown, 15/hour, 60/day and background request ceilings.

Before reserving a search, the worker checks the background request budget. Paused work stays queued with a retry time and reason. A typed local refusal racing that preflight may release only a server-owned, zero-result running reservation and requeue its matching job. Network failures and partially read searches retain their charge. Historical zero-result attempts are reclassified only when their exact query, reference account, page-zero offset and time interval match an audit entry proving a local budget refusal. Runs, observations and audit history are retained. Interrupted ranking jobs recover automatically after the lease expires without refunding the original attempt.

The detail page reads pending keyword jobs for the selected search context, shows Paused / automatic retry, failed attempts and their bounded reasons, and retains previous observed positions. While relevant jobs are pending, a visible page polls only saved CRM state (30 seconds, slowing to at most once per five minutes for a future retry). Polling and navigation never start an Upwork request.

Migrations 0087–0088 settle queued jobs already answered by the exact saved search context in one pass, retain genuine explicit fresh requests, and keep queue status separate from saved positions. Expired retry times and obsolete pause messages are not presented as future actions.

When a connected profile gains a usable public link, its initial default-keyword checks are queued automatically using the management dashboard's default search account. Saving or renaming a profile keyword atomically requests its first check in the page's selected search context and wakes the existing worker after the response. Priority-only changes and deletes do not request searches. A saved result is reused only if it includes an observation for the target profile; a search made before a newly linked identity was known cannot stand in for its first check. Initial jobs use the same lease, request budgets and search caps; a queued check is not an instant or guaranteed rank. Existing role and assignment permissions remain enforced.

### Management automation controls

Requested on 3 November 2026, initially saved and deferred; the owner then authorized implementation after the automatic first-check fix. The management screen is `/bidding/automations`.

- A separate management screen lists configured automatic instructions/tasks, what each does and which profiles/data it affects.
- Each task can be enabled or disabled and its frequency changed: daily, every 2 days, every 3 days, weekly, every 15 days or monthly.
- Show the saved frequency, last run, next planned run and current status, so management can see which instructions the CRM is following.
- Upwork fetches follow the enabled task's schedule and existing permissions, request budgets, cooldowns and queue deduplication. Merely viewing or editing the controls must not make an Upwork call.
- Distinguish content refresh, keyword ranking checks and other existing sync tasks; disabling a task must not delete saved data or silently disable unrelated services.
- Only portal owners can edit global automatic tasks. Assigned bidders/managers see the saved ranking/content schedule on their authorized profile page. Existing roles and profile assignments remain unchanged.

Automatic first-check jobs retain their requesting profile IDs. A shared search account does not need the same keyword list as the target profile; removing a keyword cancels its request only when no requesting target or the search account still tracks it. The worker-claim regression test covers a target-only keyword, cache settlement, and cancellation after removal.

Four controls cover scheduled keyword rankings, scheduled profile content, event-driven initial checks and competitor snapshot reuse. The scheduled controls default to weekly Monday 6 am India time, with the next future start; they do not dispatch an immediate migration catch-up. The event control defaults on. Competitor snapshots default to seven-day reuse, are refreshed only following ranking checks, and can be paused independently. Bidding reports and job-demand checks remain saved-data/manual actions; the controls page lists these and the fixed manual safeguards explicitly instead of inventing recurring import schedules.

Migration 0090 stores each rule, optimistic revision and audit entry. The existing worker queues only due categories, records cycle history, skips duplicate pending cycles and skips disabled automatic jobs. In-flight work can finish; manual requests can promote their specific jobs independently. Settings reads/saves never invoke the worker or Upwork. Frequencies use India calendar days and month-end clamping; monthly dates retain their anchor day. Request budgets, cooldowns, old snapshots, ranking history and permissions remain intact.
