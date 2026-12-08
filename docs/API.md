# REST API — v2

Base: `/api`. JSON bodies, `Content-Type: application/json`, `X-Dwell-Request: 1` on mutations. The default session cookie is `dwell.sid`. Same-origin requests only. Errors: `{error}`; 400 invalid input, 401 expired session, 403 denied, 404 inaccessible/missing resource, 409 stale state or conflicting membership, 429 rate limit. USD input uses decimal strings, outputs use integer cents. Timestamps are ISO strings. Due dates are calendar dates in the household time zone. Record IDs are positive 32-bit integers. An `after` cursor may also be zero. Invalid input returns 400.

### Household context and retries

A conversation or form belongs to the household displayed when it was opened. Send that ID as `household_id` on message and expense creation. Both routes require it. The web app also supplies it for new chores, invitations and leaving, and as a query parameter for household refreshes, messages, unread counts and chat events. A stale context returns 409 before any write. Earlier tabs must reload to pick up the new payloads. Historical settlement actions remain available for their original household.

The web app sends a UUID `client_id` for each new expense and repayment. Reuse the same UUID on uncertain delivery. Repeating the same normalized submission returns the original record without another event or notification. Reusing a financial key for a different operation, household, amount or split returns 409. A separate intentional transaction needs a fresh UUID. Unkeyed API submissions are independent operations. A successful write followed by a failed read is still a successful write.

## Authentication

- `GET /auth/registration`: public signup policy.
- `POST /auth/register {name,email,password}`: public registration subject to enabled flag and exact allowed email domains. Roles supplied by clients are ignored. Email and policy domains reject URL delimiters before internationalized domain conversion.
- `POST /auth/login {email,password}`, `POST /auth/logout`, `GET /auth/me`.
- Pass `addAccount: true` when logging in or registering to preserve other signed-in accounts in this browser. Each account uses a signed HttpOnly cookie.
- `GET /auth/accounts` returns `{accounts: [{id,name,email}]}` for valid sessions in this browser. Select a listed account with the `X-Dwell-Account` header on API requests, including logout. For `GET /chat/events`, pass the ID as the `account` query parameter. An unavailable selection returns HTTP 401.
- `POST /auth/password {current_password,password}`: changes password, clears `must_change_password`, revokes all sessions. New password must differ. Passwords: ≥10 characters, ≤72 UTF-8 bytes.
- Admin-created/reset accounts can only access authentication/password endpoints until changing their temporary password. All regular APIs and admin tools are gated.

## Membership and invitations

- `POST /households {name}`: create a household and historical membership; at most one active household per account.
- `POST /households/join {code}`: atomically redeem a valid, unused code. Joins are serialized and the invitation row is locked. Record `used_by`/`used_at` and notify all current members.
- `GET /household`: current household, current/historical member names, chores, recurring schedules, expenses, shares, repayments, confirmed balances and direct pairs. Current membership is required.
- `POST /household/leave {household_id?}`: revoke own unused invites, end membership, unassign unfinished chores, pause own recurring schedules, notify remaining members. Archive the household when empty. Historical ledger access remains.
- `POST /invitations {hours,household_id?}`: 1–168 hours, random 20-character hex token, one use. Max 20 unexpired unused invitations per creator.
- `GET /invitations?before=id`: creator's invitation history, newest first, 50 per page. Includes household, creation/expiry/revocation/use timestamps and user who redeemed it. Use last ID as next cursor.
- `DELETE /invitations/:id`: creator revokes an unused code; the row remains in history. Used codes cannot be revoked. Codes also stop working when creator leaves or household is archived.

## Chores

- `POST /chores {household_id?,title,notes?,assignee_id?,due_date,every_weeks?,every_days?,assignment_mode?}`: send one interval unit: 1–52 weeks or 1–365 days. An interval of 0 or both fields omitted means one-off. Unassigned fixed schedules start paused. Assign an enabled member before resuming.
- `PATCH /chores/:id {completed:boolean,completion_version?}`: complete or reopen. Each transition increments the version. A redundant transition or mismatched version returns 409 and emits no notification. The web app sends the version on completion and undo. Reopening clears an unavailable assignee.
- `PATCH /chores/:id {title,notes?,assignee_id?,due_date,scope?,every_weeks?,every_days?,assignment_mode?}`: `scope=future` also changes the recurring template and sets its next date to this occurrence's new date plus interval. Otherwise only this occurrence changes.
- `DELETE /chores/:id?scope=future`: soft removal; optional scope pauses the series. Stored comments and history remain.
- `PATCH /series/:id {active:boolean}`: pause/resume; resuming requires a current assignee.
- `PATCH /series/:id {title,notes?,assignee_id?,next_due,every_weeks?,every_days?,assignment_mode?}`: edit future generation, including reassignment after a member leaves. Missing assignee pauses schedule. Resume separately.

Recurring schedule updates require exactly one positive interval (`every_weeks` or `every_days`); supplying both is rejected. Series responses include both fields, with the unused unit set to `null`. Existing weekly requests remain supported.

`assignment_mode` is `fixed` (default for new chores and existing records) or `rotation`; omitted on edits preserves the saved mode. Rotation requires a positive repeat interval and an enabled household assignee. The first chore belongs to the selected assignee. The series `assignee_id` stores the next turn: generation rotates across current, nondeleted, enabled household members in ascending user ID order, wrapping at the end, and advances only after inserting a new occurrence. Joining members participate automatically; unavailable members are skipped. No available members pauses the series; resume selects the next available member. A member leaving only pauses fixed schedules assigned to them; rotating schedules continue with the successor if available. Completion/reopening and `scope=this` edits do not change the saved turn. A `scope=future` chore edit starts the future rotation after that occurrence's selected assignee; a series edit selects the next occurrence's assignee directly. Previously generated occurrences are not reassigned by rotation edits.

All current members may coordinate chores. Each mutation generates household notifications. Each recurring occurrence has its own completion and comments. The worker runs every minute in separate household transactions and skips busy households until the next pass. Refreshing a household generates only its own due chores. Schedules advance from scheduled dates using the household time zone, currently `America/Chicago`. Unique `(series_id,occurrence_date)` prevents duplicate generation; due occurrences missed during downtime are caught up. Historical occurrences are not rewritten by template edits.

## Financial workflows

- `GET /ledger?household_id=id`: user's household history picker, relevant expenses/payments, direct pairs and permanent events. Current members can see household net balances; former members only see their own balance and records involving them. Household membership history is required. No access to former household chat, chores or new unrelated records.
- `POST /expenses {household_id,client_id?,title,amount,payer_id,split_mode,shares:[{user_id,amount?}]}`: payer must be caller; participants must be enabled current members. `split_mode=equal|custom`; custom totals must match. Self/zero shares are immediately accepted; positive shares owed by others start pending.
- `POST /expenses/:id/decision {accept,reason?}`: a participant independently accepts/rejects their pending share. Rejection requires a reason. Only accepted amounts enter debt; other participants' decisions never redistribute shares. Payer gets notifications.
- `POST /expenses/:id/withdraw`: payer withdraws all still-pending shares; accepted shares remain effective. Accepted/rejected/withdrawn decisions cannot be overwritten.
- `POST /repayments {household_id,client_id?,from_id,to_id,amount}`: caller must be `from_id`. Submit only after external payment. Amount cannot exceed confirmed direct debt minus pending payments to the same receiver. Partial payment supported. Recipient must remain an enabled, open account; historical members can settle after leaving.
- `POST /repayments/:id/decision {accept,reason?}`: recipient accepts/rejects a pending payment. Rejection requires a reason. Only acceptance reduces debt. If debt changed, an excessive pending payment must be rejected/reviewed, not accepted.
- `DELETE /expenses/:id`, `DELETE /repayments/:id`: always forbidden for ordinary users.

No rerouting through third parties. Accepted debts/payments between the same pair net against each other. Household operations share a PostgreSQL advisory lock with other households and acquire an exclusive per-household lock. Decisions and withdrawals lock the original household. Membership and administrative mutations take the exclusive global lock. After waiting, transactions recheck the originating session and lock its row until commit. Financial records cannot be edited after submission. Events record creation, decisions, withdrawal and administrator voids. All sums use integer cents. Admin voids can create a refund owed; past decisions and payment history remain visible.

## Notifications and conversations

- `GET /notifications?before=id`: 50 newest `{items,hasMore,unread}`, household labels and structured translatable event data.
- `POST /notifications/read {id?}`: own notification or all own notifications. Does not remove audit/financial history.
- `GET /messages?chore_id=id&before=id` (or `&after=id`): household chat when no chore specified; completed-chore thread otherwise. Page of 50 in ascending display order, `{items,hasMore}`. Before cursor returns older messages. The mutually exclusive `after` cursor (including 0) returns up to 50 newer messages in ascending order; continue from the last returned ID while `hasMore` is true. Reopened chore threads remain readable.
- `POST /messages {household_id,body,anonymous?,chore_id?,client_id?}`: 1–1000 Unicode code points after trimming. Comments can be added only to completed, nondeleted chores. No limit on total comment count. Twenty posts/reports per minute per user. Muted users cannot post. An optional UUID `client_id`, unique per author, makes retries idempotent: identical content returns the original ID; reuse with different content or conversation returns 409.
- `GET /chat/events`: authenticated same-origin SSE stream shared by chat/comments and badges in each browser tab. `ready` requests a full resync, `changed` carries only `{kind: "insert"|"update", chore_id}`, and `revoked` closes a no-longer-authorized stream. Commit-time PostgreSQL LISTEN/NOTIFY reaches every app instance. Session expiry, account status and current household membership are checked before every event and on 25-second heartbeats. No author identity or message body travels on the stream. Reconnect/return-to-tab resync also picks up moderation changes missed offline. No event replay cursor is required.
- `GET /chat/unread?after=id`: count/latest incoming household chat messages after local last-seen ID.
- `POST /messages/:id/report {reason}`: current household only, reason ≤500 characters, one report per reporter/message. Immutable body snapshot; admin notification.

Ordinary responses never include anonymous author IDs/names, even when the viewer is an admin; `mine` only identifies the viewer's own post. Hidden bodies are omitted. Text is React-escaped. Message bodies can contain `[img]https://example.com/photo.jpg[/img]`. The browser loads tagged HTTPS images directly from their host with no referrer. The API stores the markup as part of the 1000-character body. Bare HTTPS URLs are clickable links. Chat uses SSE invalidations and incremental HTTP fetches; notifications/ledger poll every 10 seconds while visible. Chat last-seen is per user/household in local storage; notifications are persistent per user in PostgreSQL.

## Administrator

All routes below require an active administrator with no temporary-password restriction. Mutations recheck roles under the same transaction lock and append `admin_audit`. Privileged identity/report/finance reads are audited too.

- `GET /admin/overview`, `/admin/users?q=&page=`, `/admin/households?q=&page=`, `/admin/audit?page=`: paginated management lists (25/page). Open chores exclude removed tasks and archived households.
- `GET/PATCH /admin/settings`: `{registration_enabled,allowed_email_domains}`; exact domains, no wildcard/subdomain matching. This constrains submitted addresses; email ownership verification is not implemented.
- `POST /admin/users {name,email,password,current_password}`: ordinary account with temporary password; bypass public signup restrictions. No password in response or audit.
- `PATCH /admin/users/:id {disabled:boolean}` or `{is_admin:boolean}`: one field per request. Cannot change own role/status; retain an active admin. Disabled accounts lose sessions and unfinished assignments. Their fixed schedules pause and rotating schedules advance to an eligible roommate. Re-enabling an account does not restore old assignments.
- `PATCH /admin/users/:id/profile {name,email,current_password}`: email changes revoke sessions.
- `POST /admin/users/:id/password {password,current_password}`: reset to temporary password and revoke sessions.
- `POST /admin/users/:id/revoke-sessions {current_password}`.
- `GET /admin/users/:id/impact`, `/admin/households/:id/impact`: records that remain in history plus affected members.
- `DELETE /admin/users/:id {confirmation:email,current_password}`: close login, remove credentials/email/name, end membership and revoke invites/sessions. Withdraw undecided shares involving the closing account with ledger events and counterpart notifications. Preserve the tombstone ID, all earlier decisions and payment records. Already closed payers cannot acquire new accepted shares.
- `PATCH /admin/households/:id {name}`.
- `POST /admin/households/:id/rotate-invite`: retained endpoint name; now revokes all unused invitations, never creates a static code.
- `DELETE /admin/households/:id {confirmation:name,current_password}`: archive household, notify/release members, revoke invitations, pause schedules. Preserve financial history and own settlement access.
- `GET /admin/community/households`: all current/archived household choices.
- `GET /admin/community/messages?household_id=id&before=id`: all chat/comments, real identities, hidden content, 50/page.
- `GET /admin/reports?before=id`: all reports including original snapshot and true author, 50/page.
- `PATCH /admin/reports/:id {status:resolved|dismissed,reason}`: resolve once, retain decision, notify reporter.
- `POST /admin/messages/:id/hide {reason}`: hide content from members while preserving original for moderation. Notify author.
- `POST /admin/users/:id/mute {hours,reason}`: 0–168 hours; zero unmutes; notify user.
- `GET /admin/finance?household_id=id`: full ledger and events for review.
- `POST /admin/finance/expenses/:id/void {reason,current_password}` or `/repayments/:id/void`: void once, recalculate balances, notify parties and preserve before-state in financial history. Never delete the underlying record.

### Chat proxy configuration

SSE responses set `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-store, no-transform`. Keep `/api/` uncached in reverse proxies/CDNs; do not buffer or transform the event stream. Heartbeats every 25 seconds keep the connection active through nginx’s default 60-second upstream read timeout. No WebSocket upgrade configuration is needed. Each server instance reserves one PostgreSQL connection for LISTEN; browser connections do not hold database connections.
