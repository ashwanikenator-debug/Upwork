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

Individual comparison title cards and expanded table headers show both observed organic ranks. Your rank is joined to the exact benchmark search run, never a newer/different keyword or reference account. Partial absence remains unknown; checked timestamps, content snapshot dates and competitor seven-day reuse date are visible. This display uses the existing saved observations and cache, with no extra fetch or schedule change.
