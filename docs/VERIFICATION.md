# Verification — collaboration v2

Tested on October 28, 2026 using an isolated PostgreSQL database, a separately built frontend, Node.js, Chromium/Playwright and axe-core. Synthetic browser screenshots live in `docs/desktop-overview.png`, `docs/mobile-overview.png` and `docs/notifications-mobile.png`.

## Automated checks

- Production Vite build passed.
- Node test suite: 13 tests including eight real-database workflow subtests, monetary invariants and exact registration-domain matching.
- Playwright: seven complete browser tests passed, covering desktop/mobile roommates, administration, community moderation, registration/credential controls, English/Chinese and accessibility.
- No untranslated literal labels found in the new user/admin screens; source diff whitespace check passed.

API tests verify single-use invite races, expiry/revocation, per-share accept/reject/withdrawal, exact rounding, no third-party debt rerouting, duplicate-decision rejection, concurrent payment reservations, recipient-only confirmation, partial/rejected payments, recurring-generation idempotency, future schedule reassignment, membership notifications, anonymous identity omission, cross-household isolation, reports/snapshots, moderation/muting, 1000 Unicode-code-point limits, former-member settlement privacy, retained account/household financial history, reasoned admin voids, public-signup bypass for manual creation and mandatory temporary-password changes. A queued request cannot create a household after its account is disabled while waiting for the transaction lock.

Browser coverage verifies complete UI flows for manual creation and first-login password change, configurable single-use invitations, household joining, anonymous chat and HTTPS links without image loading, reporting/hiding/resolving, completed-chore comments, leaving and historical settlements, notifications and mark-read, recurring chores, equal/custom split validation, accepting shares, submitting/confirming payment, profile/password/session management, registration pause/domain policy, close/archive confirmation, login/logout and audit history. Automated WCAG A/AA scans cover login, dashboard, chore dialog, mobile household, notifications and admin views. Overflow checks include phone and desktop sizes. This is automated coverage, not accessibility certification or user evaluation.

## Corrections found during verification

- Payment form defaults now refresh when independently confirmed shares change the available payment amount.
- Removed a duplicated language switch from standalone pages.
- Recheck account/session validity after transaction-lock waits so queued operations cannot recreate membership after disable/closure.
- Validate recurring intervals and retain independent occurrence uniqueness; allow reassignment of paused schedules after a member leaves.
- Preserve all ledger rows and audit actor references during account closure/household archival; history now uses explicit voids instead of ordinary deletion.

## Production and archive

The stage 1 source, Git bundle, database and server configuration are preserved in `/var/backups/dwelltogether-stage1/`; checksums passed. Stage tag: `stage1-before-collaboration-v2`. The v2 database preparation verified that exactly one active administrator was copied with the identical password hash, no forced password change, and no household/expense data. Cutover completed successfully: HTTPS health returned 200, unauthenticated admin API returned 401, English/Chinese browser login screens loaded without runtime errors, and production contains exactly one retained administrator with zero households, expenses or messages. Application, nginx, PostgreSQL and the daily backup timer are active. A fresh v2 production dump was created and its archive contents verified. Cutover and rollback instructions are in `UPGRADE_V2.md`.

## Remaining course deliverables and boundaries

The app is implemented; real peer heuristic evaluation, a documented revision based on that evaluation, and the team's final recorded video remain separate course deliverables. No peer results or recording are fabricated. The owner has subsequently authorized publication to the project's GitHub repository.

Currency is USD; no money moves through this app. Recurrence follows America/Chicago dates; notifications display timestamps in the browser locale. Email domain restrictions do not verify mailbox ownership, and no email-recovery service is configured. Chat last-seen is local to each browser; notification read state persists in the database. Chromium was tested; Safari/Firefox and assistive-technology user sessions were not. Backups are local; no off-server destination is configured.


## Interface refresh verification

The mobile-first interface refresh was built separately from the live frontend. All eight browser scenarios passed: seven completed in the final batch before the runner was terminated, and the remaining management scenario passed in a separate run. Formatting and diff whitespace checks passed. No server API or database schema changed.

New coverage verifies that simultaneous incoming and outgoing debts remain visible even when the net balance is zero, pending expense and repayment review, immediate dashboard updates after confirmation, Chinese/English navigation, chat sending with the composer in view, 320–1440 pixel layouts, and automated accessibility checks of populated screens. Synthetic screenshots and implementation notes are in `DESIGN_AND_EVALUATION.md`.


## Production release verification

The interface release (`8a40d69`) was published to the public HTTPS hostname after the production build matched the tested assets byte for byte. The old frontend was archived before the index was replaced atomically, and older hashed assets remain available for existing browser sessions. The Node process and database did not require a restart or migration.

Public browser checks initially exposed truncated JavaScript responses: nginx logged permission-denied failures while opening proxy temporary files, and Chromium reported `ERR_HTTP2_PROTOCOL_ERROR`. The same failure was present in earlier logs for the previous bundle. The site's proxy now uses `proxy_max_temp_file_size 0`, retaining memory buffering without disk spooling. The configured HTTPS site passed `nginx -t` and was reloaded; TLS and visitor-IP settings were preserved. See the [nginx directive documentation](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_max_temp_file_size).

After the fix, public HTML, JavaScript and CSS matched the release. Fresh Chromium sessions at desktop and phone widths loaded the new login interface and switched English/Chinese without application errors or failed same-origin requests. Unauthenticated administrator access returned 401, and the public health endpoint returned `{"status":"ok"}`. No production test accounts or financial records were created.
