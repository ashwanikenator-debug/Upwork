# Profile report and zero-hours alerts

Apply migration 0047 before deploying its application code. Copy migrations 0046
and 0047 to the deployment migration directory too: replaying the older notification
constraint without its updated kind list would reject existing `no_hours` records.

Owners can grant/revoke individual **Profile report** access on that page.
Managers and other roles do not receive access automatically. A grant allows all
connected profiles' contract metadata, not chat content or sending permissions.
Every grant/revoke is recorded in Activity; direct table writes have no RLS policy.

Weeks use Monday–Sunday in **Asia/Kolkata**, matching the existing hours report.
New-contract labels use Upwork's start date, never the date first synced. These are
contract counts, not distinct first-ever clients. Mirror data retains the existing
24-hour cache ceiling. Contract actuals are stored atomically in the existing daily
time-report rows; seven complete fresh days are required. Existing daily rows fill
on the normal rate-limited sync cycle. Until then the UI says Data pending.

Zero-hours review alerts require an active hourly contract that started before the
completed week, unambiguous profile attribution, fresh contract data and seven
explicit daily zeros. Owners and the current responsible manager/TL receive one
portal notification per contract/week. No contract is automatically paused/closed.

## Enable email only after configuring the sender

In the VPS deployment `.env` (never Git), configure:

```
REPORT_EMAIL_ENABLED=true
REPORT_SMTP_HOST=your-provider-host
REPORT_SMTP_PORT=587
REPORT_SMTP_USER=your-provider-user
REPORT_SMTP_PASS=your-provider-secret
REPORT_SMTP_FROM=verified-sender@your-domain
```

Use port 587 with required STARTTLS or port 465 with TLS. Recreate the portal
container to load these variables. Without a complete configuration emails remain
queued; portal notifications are independent. Review the queue before enabling:
eligible queued alerts from the current reporting week will then send automatically.

Outbox entries are unique by recipient/contract/week and claimed atomically.
Current responsibility and zero-hours eligibility are checked before delivery.
Stale-week, paused, no-longer-zero and no-longer-authorized entries are cancelled.
`sent` means SMTP accepted the message, not proof of inbox delivery. Failures become
`error`; interrupted claims remain `sending`. Check provider delivery logs before
manually resetting either status to `pending`, to avoid duplicates. Email Activity
records deliberately omit credentials and email message contents.

Back up portal-owned `profile_report_access` and `report_email_outbox` together with
other permissions and operational tables. Do not retain the Upwork mirror in backups.
