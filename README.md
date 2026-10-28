# DwellTogether

A responsive roommate coordination app for CS 409. React + Vite frontend, JavaScript / Express REST API, PostgreSQL persistence, and database-backed sessions.

Live: https://dwelltogether.bloomintoyou.org

## Features

- Register, log in, and log out; create one household or join with a private invitation code.
- Personal dashboard showing assigned chores, overdue tasks, and an explicitly labeled net balance.
- Create/edit/delete chores with assignee, due date, notes, and shared completion history. Complete/reopen chores, with an Undo notification.
- Record expenses paid by any household member; select participants and split equally or enter individual amounts. Review shares before saving.
- Household balances and suggested repayments. Record money paid outside the app; no payment processing.
- Expense detail and creator-only deletion; creator-only repayment deletion to correct mistakes.
- Responsive navigation, native keyboard-accessible dialogs, form validation, empty states, loading states, and error feedback.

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

1. Create `dwelltogether_test` and a `.env.test` with its database URL, a test session secret, `NODE_ENV=test`, `APP_ORIGIN=http://127.0.0.1:3001`, and `PORT=3001`.
2. `npm run build`
3. `node --env-file=.env.test server/index.js` in another terminal.
4. `npm test` runs monetary invariants and real-database API integration tests.
5. `npx playwright install --with-deps chromium`
6. `npx playwright test` runs two-user desktop/mobile browser flows. `TEST_URL` can override the test origin; never point destructive tests at production.

Browser screenshots from the test environment are saved in `docs/desktop-overview.png` and `docs/mobile-overview.png`. These contain synthetic test data, not real household data.

## Repository layout

- `src/main.jsx`, `src/style.css`: React interface and responsive design.
- `server/index.js`: REST API, authentication, household access, and static frontend hosting.
- `server/schema.sql`: PostgreSQL schema and indexes, initialized idempotently.
- `server/money.js`: integer-cent parsing, equal splitting, and suggested transfers.
- `tests/`: monetary invariants, API authorization and lifecycle tests, browser workflows.
- `deploy/`: service, nginx, and backup configuration.
- `docs/API.md`: endpoint contract and permission rules.
- `docs/DESIGN_AND_EVALUATION.md`: design decisions, evaluation protocol, and truthful evaluation status.
- `docs/FINAL_SUBMISSION.md`: course delivery checklist and video storyboard.

## Data and security decisions

Passwords are bcrypt hashed with cost 12; plaintext passwords never enter the database. Sessions are stored in PostgreSQL, regenerated at login, and destroyed at logout. Production cookies are Secure, HttpOnly, SameSite=Lax. Mutating API calls require a custom request header and matching Origin when supplied. No cross-origin access is enabled. Auth routes and all API routes are rate-limited. Helmet supplies browser security headers. Queries are parameterized; household-scoped predicates and server-side membership checks protect records.

Every amount is an integer number of USD cents. Equal splits distribute any remainder one cent at a time in participant order; the preview uses the same rule. Custom shares must exactly equal the total. Expenses and shares are saved atomically. Positive balance means a member is owed money, negative means they owe money. Suggested transfers settle the net household balance; they may differ from the original purchase payer. Repayments update the ledger without moving money.

All household members can manage chores and create expenses; the creator can delete an expense or repayment. You can only record a repayment if you are its payer or recipient. Invitations grant household membership and must be shared privately. No email verification/password recovery, membership removal, recurring chores, notifications, currency conversion, or real payments are included in the proposal scope.

## Production operations

The server runs as the unprivileged `dwell` system user. Secrets are in root-readable `/etc/dwelltogether.env`. Database listens locally. `deploy/dwelltogether.service` provides startup and crash restart; nginx terminates HTTPS; Certbot handles renewal.

- Update: `npm ci && npm run build`, then `sudo systemctl restart dwelltogether`.
- Status: `systemctl status dwelltogether nginx postgresql`.
- Logs: `journalctl -u dwelltogether`.
- Health: `curl -f https://dwelltogether.bloomintoyou.org/api/health`.
- Backups: daily local PostgreSQL custom-format dumps in `/var/backups/dwelltogether`, retained 14 days by `dwelltogether-backup.timer`. These are local backups; arrange an off-server copy for disaster recovery.
- Restore to a NEW empty database: `sudo -u postgres pg_restore --no-owner --role=dwell --dbname=NEW_DATABASE /path/to/backup.dump`; point the app at it after verification. Do not overwrite the live database without a recovery plan.

Course evaluation, peer feedback, video recording, and repository sharing still require the team's participation. See the submission checklist; the app alone is not all course deliverables.

## Administrator panel

Open `/admin` after signing in with an administrator account, or use **Admin panel** in the sidebar (also available during household onboarding). The panel includes searchable, paginated user and household lists, system counts, role changes, disable/enable, household rename, invitation reset, and a paginated audit log. Changes require an in-app confirmation. Disabling a user preserves their records but revokes their sessions. Ordinary users receive HTTP 403 from admin endpoints.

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

Admins can permanently delete an account or dissolve a household after reviewing record counts and entering the target email/household name and their own password. Account deletion removes all records involving that user, including entire shared expenses; other members' balances are recalculated. Unrelated records are retained. Household dissolution deletes the entire household ledger and chores but retains member accounts with no household. These operations cannot be undone in the UI. No production accounts or households are removed merely by deploying these features.

The administrator audit log records registration settings, profile changes, password resets, sign-outs, deletions, and dissolutions. Deleted administrator identities become anonymous references rather than breaking the log. See `docs/API.md` for precise deletion semantics and request formats.
