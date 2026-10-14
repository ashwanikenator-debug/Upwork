# Account welcome email

Welcome emails are sent once, immediately after successful account and reporting-role provisioning, for each new account (including bulk creation). Existing users are not backfilled. Password reset remains a separate manual workflow.

Set these variables securely in `deploy/.env` and recreate the portal container:

- `ACCOUNT_EMAIL_ENABLED=true` (leave disabled until SMTP authentication/testing succeeds)
- `ACCOUNT_SMTP_HOST`: provider's outgoing server
- `ACCOUNT_SMTP_PORT=465` for implicit TLS, or `587` for mandatory STARTTLS
- `ACCOUNT_SMTP_USER`: authenticated mailbox username
- `ACCOUNT_SMTP_PASS`: secret, never committed or logged
- `ACCOUNT_SMTP_FROM`: verified/authorized sending address
- `PUBLIC_URL`: correct HTTPS CRM origin (passed as `NEXT_PUBLIC_APP_URL`)

The selected sender is `no-reply@softtrix.com`, display name Softtrix CRM. The administrator provided HostGator outgoing host `gator4120.hostgator.com` and port `465`. Verify authentication and sender authorization before enabling.

Welcome email configuration is independent of `REPORT_EMAIL_ENABLED`. Do not enable report emails as a side effect: that can release existing alert queues.

The generated password appears in that individual's email as requested; no mandatory reset is imposed. SMTP credentials stay server-only. Generated passwords are not persisted to an application email outbox or audit log. They are returned only to the authorized account creator for private fallback sharing. Email body/SMTP error logging is disabled.

Status `accepted` means accepted by SMTP, not proof of inbox delivery. Failures or uncertain results keep the account created and do not auto-retry. The UI shows a per-user delivery status and preserves credentials while the form is open. A provisioning failure skips sending until the account is repaired; there is no automatic replay of credentials.

Test SMTP authentication and a harmless message to an explicitly approved test recipient before enabling. Never create a production test user or email existing users just to test this feature. Rotate any credentials previously shared in a group via a protected administration channel.
