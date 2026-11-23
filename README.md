# DwellTogether

A responsive roommate coordination app for CS 409. React + Vite frontend, JavaScript / Express REST API, PostgreSQL persistence, and database-backed sessions.

Live: https://dwelltogether.bloomintoyou.org

## Features — v2

- English / Simplified Chinese; browser-language detection and persistent manual switching.
- Signup controls, sessions, account management, admin-created users with mandatory temporary-password change.
- Single-use invitations with configurable expiry, revocation, redemption history and join notifications.
- Leave a household without losing personal settlement history; revoke invites and release unfinished chores.
- One-off and recurring chores (1–365 days or 1–52 weeks), fixed or rotating assignees, occurrence-specific comments, future schedule edits, pause/resume, completion/reopen and household notifications.
- Household chat and completed-chore comments, optional anonymity, HTTPS links and inline images, 1000 Unicode-character limit, unread counts and reports. Administrators can inspect identities, hide content, review reports and mute accounts.
- Self-paid shared expenses, exact equal/custom split preview, independent participant acceptance/rejection, withdrawal of pending shares.
- Direct pairwise debts, partial external payment records and recipient confirmation; pending payment reservations prevent overpayment.
- Permanent financial history, reasoned admin voids, archived households and anonymized closed accounts.
- Responsive navigation, keyboard-accessible dialogs, validation, empty/loading/error states.

The original stage is tagged `stage1-before-collaboration-v2`. See [upgrade/rollback](docs/UPGRADE_V2.md) for protected backups and database switching. Version 2 requires a fresh database; it deliberately rejects the legacy schema instead of silently starting against it.

## Local development

Requires Node.js 20.19+ and PostgreSQL 15+.

1. Create a PostgreSQL role and database owned by that role.
2. `npm ci`
3. Copy `.env.example` to `.env`; set the database URL and a long random session secret. Do not commit secrets.
4. `node --env-file=.env server/index.js` starts the API on 127.0.0.1:3000 and initializes the schema.
5. In another terminal, `npm run dev`; open http://localhost:5173. The Vite development proxy forwards `/api` requests.
6. `npm run build` builds the production frontend. In production, the API serves `dist` through nginx and HTTPS.

Keep `APP_ORIGIN` exactly equal to the browser origin (including port). Production sessions require HTTPS. Backend listens only on loopback; expose through the reverse proxy.

## Tests

Use a separate database; tests create households and accounts.

1. Create a fresh v2 `dwelltogether_v2_test` and a `.env.test` with its database URL, a test session secret, `NODE_ENV=test`, `APP_ORIGIN=http://127.0.0.1:3001`, and `PORT=3001`.
2. `npm run build -- --outDir /tmp/dwell-v2-dist --emptyOutDir` and set `STATIC_DIR=/tmp/dwell-v2-dist` in `.env.test` to avoid replacing the live frontend.
3. `node --env-file=.env.test server/index.js` in another terminal.
4. `npm test` runs monetary invariants and real-database API integration tests.
5. `npx playwright install --with-deps chromium`
6. `npx playwright test` runs two-user desktop/mobile browser flows. `TEST_URL` can override the test origin; never point destructive tests at production.

Browser screenshots from the test environment are saved in `docs/desktop-overview.png` and `docs/mobile-overview.png`. These contain synthetic test data, not real household data.

## Repository layout

- `src/main.jsx`, `src/style.css`: React interface and responsive design.
- `server/index.js`: REST API, authentication, household access, and static frontend hosting.
- `server/schema.sql`: PostgreSQL schema and indexes, initialized idempotently.
- `server/money.js`: integer-cent parsing and equal splitting. Pairwise balances are calculated in `server/domain.js`; the legacy transfer helper is not used by v2.
- `tests/`: monetary invariants, API authorization and lifecycle tests, browser workflows.
- `deploy/`: service, nginx, and backup configuration.
- `docs/API.md`: endpoint contract and permission rules.
- `docs/DESIGN_AND_EVALUATION.md`: design decisions, evaluation protocol, and truthful evaluation status.
- `docs/FINAL_SUBMISSION.md`: course delivery checklist and video storyboard.

## Data and security decisions

Passwords are bcrypt hashed with cost 12; plaintext passwords never enter the database. Each signed-in account has a PostgreSQL session that ends on logout. Production cookies are Secure, HttpOnly, SameSite=Lax. Mutating API calls require a custom request header and matching Origin when supplied. No cross-origin access is enabled. Auth routes and all API routes are rate-limited. Helmet supplies browser security headers. Queries are parameterized; household-scoped predicates and server-side membership checks protect records.

Every amount is an integer number of USD cents. Equal splitting allocates remaining cents in participant order; custom shares must match the total. Only accepted shares create debts and only accepted payments reduce them. Balances are calculated directly between the original parties, without routing debts through other roommates. Transactions serialize financial decisions and membership changes. Pending repayments reserve the available direct debt.

Users cannot delete financial records. Admins may void them with a reason, keeping original events and notifying parties. Closing an account anonymizes its profile and retains a stable historical ID; archiving a household releases members while preserving their own settlements. Historical members cannot read the former household's chat or chores. Admin-specific identity inspection is audited; normal APIs omit anonymous author identities.

Chore schedules run every minute using America/Chicago calendar dates and generate independent occurrences; a unique series/date constraint prevents duplicates. Chat uses one shared Server-Sent Events (SSE) connection per browser tab, with incremental message fetches on commit-time PostgreSQL notifications. Reconnect/visibility recovery resynchronizes the current page, including moderation changes; a 15-second fallback runs only while SSE is disconnected. Notifications/ledger refresh every ten seconds while visible. No actual payment processing, email ownership verification or email password-recovery service is configured.

In chat or chore comments, choose **Insert image** to open Postimages or paste a direct HTTPS image URL from another host. The composer inserts `[img]https://example.com/photo.jpg[/img]` at the cursor. You can also type the tags yourself or include several images in one message. Send the draft to display the images in the conversation. A bare URL stays clickable.

## Production operations

The server runs as the unprivileged `dwell` system user. Secrets are in root-readable `/etc/dwelltogether.env`. Database listens locally. `deploy/dwelltogether.service` provides startup and crash restart; nginx terminates HTTPS; Certbot handles renewal.

- Update: `npm ci && npm run build`, then `sudo systemctl restart dwelltogether`.
- Status: `systemctl status dwelltogether nginx postgresql`.
- Logs: `journalctl -u dwelltogether`.
- Health: `curl -f https://dwelltogether.bloomintoyou.org/api/health`.
- Cloudflare Proxy: see [Cloudflare deployment](docs/CLOUDFLARE.md) for strict HTTPS, trusted visitor IPs and API cache settings.
- Backups: daily local PostgreSQL custom-format dumps in `/var/backups/dwelltogether`, retained 14 days by `dwelltogether-backup.timer`. These are local backups; arrange an off-server copy for disaster recovery.
- Restore to a NEW empty database: `sudo -u postgres pg_restore --no-owner --role=dwell --dbname=NEW_DATABASE /path/to/backup.dump`; point the app at it after verification. Do not overwrite the live database without a recovery plan.

Course evaluation, peer feedback, video recording, and repository sharing still require the team's participation. See the submission checklist; the app alone is not all course deliverables.

## Switching accounts

Choose **Switch account** beside the avatar, then **Add account** to sign in as another roommate. Choose a name in the same menu to switch back. Each tab remembers its selection on refresh, so two tabs can show different roommates during a demo. Logging out removes the current account from this browser and opens another signed-in account if one is available.

## Administrator panel

Open `/admin` after signing in with an administrator account, or use **Admin panel** in the sidebar (also available during household onboarding). The panel includes searchable, paginated user and household lists, system counts, role changes, disable/enable, household rename, unused-invitation revocation, and a paginated audit log. Changes require an in-app confirmation. Disabling a user preserves their records but revokes their sessions. Ordinary users receive HTTP 403 from admin endpoints.

To bootstrap a specifically authorized, already registered account from the server:

```sh
sudo node --env-file=/etc/dwelltogether.env server/promote-admin.js user@example.com
```

This does not create an account or password. The CLI grant is logged as `user.bootstrap_admin`. There is no default administrator password or registration-based automatic privilege grant. Refresh the page after a grant to reveal the entry.

`tests/browser/admin.spec.js` uses only the dedicated `_test` database and covers unauthorized access, forged registration fields, self-protection, session revocation, restore, live role changes, household changes, audit records, mobile overflow, and automated accessibility.

## Language support

The interface supports English and Simplified Chinese. On a first visit, a primary browser language starting with `zh` (including `zh-CN`, `zh-TW`, or `zh-HK`) selects Chinese; other languages default to English. The language bar is available on login, onboarding, household, and admin pages. A manual selection takes priority and is saved to `localStorage` as `dwell.language`, synchronized across tabs, and kept across refreshes and sign-in/out. If storage is unavailable, switching still works for the current page.

Switching rerenders the UI without reloading or resetting form drafts. Document language/title, dates, monetary formatting, accessible labels, validation errors, and admin action labels follow the choice. Names, household names, chore/expense descriptions, and audit values entered by users are not translated. Currency remains USD. English is the source-message fallback; Chinese messages live in `src/zh.json`, with language selection and interpolation in `src/i18n.jsx`.

`tests/browser/language.spec.js` covers automatic detection (including traditional-Chinese browser locales), manual overrides/persistence, unavailable browser storage, preserved drafts and user content, Chinese household/admin workflows, translated server errors, responsive layout, and accessibility.

### Extended administration

The **Registration settings** tab can pause signup or restrict it to listed email domains. Restrictions apply to new accounts only, use exact domain matching, and do not verify mailbox ownership. Existing users keep their ability to log in. Domain rules and the paused state are shown on the signup page. Settings are saved in PostgreSQL and survive service restarts.

Admins can edit a user's display name and email, reset the login password, or sign out all devices. Credential changes and session revocation require the acting admin's current password. Passwords are hashed and never written to audit records. Changing the current admin's own email/password or revoking their sessions returns them to login.

Administrators can close/anonymize accounts and archive households after reviewing preserved record counts and confirming their own password and the target identity. These operations retain financial/audit history; they never cascade-delete shared expenses. The dedicated stage 1 archive preserves the original test dataset, while v2 starts with only the authorized administrator account.

## Collaboration and financial administration

From **Admin panel → Community, finance & create user**, administrators can create ordinary accounts, inspect all household chats/comments (including original anonymous identities), review reports, hide messages, mute/unmute users and inspect/void financial records. Accesses to identity/report/financial review screens are audited. Each record void requires a reason and current administrator password. Regular account/profile/password controls and registration settings remain in `/admin`.

The interface explains anonymity to members before they post. Report reasons and original message snapshots are retained. Closing an account removes its login credentials and profile email/name, but does not scrub user-authored text or audit evidence. See [API contracts](docs/API.md) and [verification](docs/VERIFICATION.md).

Recurring chores support intervals of 1–365 days or 1–52 weeks. Choose the repeat unit when creating a chore or editing its future schedule; an interval of 0 creates a one-time chore. Existing weekly schedules retain their intervals when the server applies the idempotent schema update on startup.

For shared recurring chores, choose **Rotate among roommates** under **Assignment mode**. The selected assignee handles the first occurrence; each newly generated occurrence advances to the next available roommate in the displayed order, wrapping at the end. All current, enabled roommates participate automatically. New roommates join the rotation; departed, deleted or disabled members are skipped. With one eligible roommate, that person keeps taking turns; with none, generation pauses until the schedule is resumed. Completion/reopening and edits to one occurrence do not move the rotation. Editing the future schedule lets you choose the next roommate or switch back to a fixed assignee. Existing schedules retain their fixed assignees.
