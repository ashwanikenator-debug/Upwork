# Portal notification centre

Migration `0046_notification_centre.sql` extends the existing recipient-private notification table. It does not backfill announcements for existing assignments. Legacy alerts remain visible. No WhatsApp or email is sent.

## Delivery

- Reporting change: subject, new/previous supervisor, relevant managers, all active owners.
- Project assignment: worker, previous worker/supervisor, execution TL, project manager, TL's reporting manager, all active owners.
- Contract activation/pause and plan confirmation: current responsible hierarchy and active owners. Unrelated managers are excluded.
- Activity-based alerts run as deferred transaction triggers: rollbacks cannot leave notifications; delegation observes its final manager. Duplicate assignments, unchanged confirmations, and unchanged status syncs do not repeat alerts.
- Contract cache expiration alone is not a new activation. Status changes arrive after Upwork sync detects them; the existing approximately six-hour contract refresh interval is unchanged.

## Presentation and privacy

The authenticated feed returns only the current active user's alerts. A read flag is independent from current execution review state. Action required is recomputed from the live contract, current TL/worker and confirmation version; its filtered list contains one latest actionable alert per project. Owners/managers receive an actionable routing alert if an active project has no eligible TL.

One provider per app shell polls the portal (not Upwork) every 15 seconds on a visible page. Unread count refresh does not play a sound. New unread events can show a nine-second popup and gentle pulse in the focused portal tab. A per-user browser watermark and Web Lock prevent the same event from replaying across refreshes/tabs. With browser storage unavailable only in-memory deduplication is possible. First visit quietly establishes a baseline; older unread alerts remain in the centre.

Sound is opt-in for each tab via a user gesture and must be enabled again after a full reload. Mute stops notification sounds. Background/closed portal tabs do not promise audio delivery; saved alerts catch up on return. Preview alert is client-only and never writes to the database. Motion respects reduced-motion preferences.

## Verification

`scripts/test-db.sh` replays all migrations twice in disposable Postgres and runs `rls_test.sql` plus `notifications_test.sql`. Tests cover recipient routing, unrelated/inactive users, transaction rollback, repeated saves/syncs, reactivation, per-user read state, and read-versus-action semantics. Frontend helpers are covered by `src/lib/notifications.test.ts`.
