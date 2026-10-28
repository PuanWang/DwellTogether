# REST API

Base path: `/api`. JSON requests/responses. For POST/PATCH/DELETE send `Content-Type: application/json` and `X-Dwell-Request: 1`. Authentication uses the `dwell.sid` session cookie. Errors are `{ "error": "human-readable message" }`, with 400 validation, 401 unauthenticated, 403 forbidden/origin, 404 unavailable record, 409 conflict, and 429 rate limit. Unrecognized errors return a generic 500 message.

| Method | Path               | Input / response                                                                                                                            |
| ------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/health`          | Database connectivity, `{status:"ok"}`                                                                                                      |
| POST   | `/auth/register`   | `{name,email,password}` → `{user}` (201); passwords 10 characters through 72 bytes                                                          |
| POST   | `/auth/login`      | `{email,password}` → `{user}`                                                                                                               |
| POST   | `/auth/logout`     | Destroy session                                                                                                                             |
| GET    | `/auth/me`         | `{user:{id,name,email,household_id}}`                                                                                                       |
| POST   | `/households`      | `{name}` → household with private invite code (201); only before joining a household                                                        |
| POST   | `/households/join` | `{code}` → household; only before joining a household                                                                                       |
| GET    | `/household`       | Authenticated user's household, members, chores, expenses with shares, repayments, balances, suggested transfers in one consistent snapshot |
| POST   | `/chores`          | `{title,notes?,assignee_id,due_date:"YYYY-MM-DD"}` (201)                                                                                    |
| PATCH  | `/chores/:id`      | Either `{completed:true/false}` OR full `{title,notes?,assignee_id,due_date}`                                                               |
| DELETE | `/chores/:id`      | Remove household chore                                                                                                                      |
| POST   | `/expenses`        | `{title,amount:"12.01",payer_id,split_mode:"equal"/"custom",shares:[{user_id,amount?:"6.01"}]}` (201)                                       |
| DELETE | `/expenses/:id`    | Creator-only removal; shares cascade and balance recalculates                                                                               |
| POST   | `/repayments`      | `{from_id,to_id,amount:"6.00"}` (201); caller must be payer or recipient                                                                    |
| DELETE | `/repayments/:id`  | Creator-only removal; balances recalculate                                                                                                  |

For monetary inputs, strings are recommended. Inputs use dollars and allow at most two decimal places; output amounts and balances use integer cents. Amounts must be positive and at most $9,999,999.99; individual custom shares may be zero. Custom totals must match exactly. Participant IDs must be unique household members. The payer can be excluded from the participating shares.

No household ID supplied by the caller is trusted; the session user's stored household determines scope. Households are intentionally fixed at one per account. Names, chore titles, and expense descriptions are plain text. Date-only chores are stored without timezone; completion and ledger events use timestamp with timezone.

## Database relationships

`households → users` (membership); `households → chores / expenses / repayments`; `expenses → expense_shares`; user IDs identify the chore assignee, expense payer/participants, repayment parties, and creator. Session rows live in `session` (managed by connect-pg-simple). Foreign keys and transaction boundaries protect ledger integrity.

## Administration

Administrators use `/admin`. All `/api/admin/*` endpoints require a currently active administrator; role checks happen on the server, not just in the UI. Registration ignores role/status input. Administrators without a household can access the panel.

- `GET /admin/overview`: counts of users, disabled accounts, active administrators, households, open chores, and expenses.
- `GET /admin/users?q=&page=1`: name/email search; 25 records per page, with `hasMore`. Never returns password hashes or sessions.
- `PATCH /admin/users/:id`: exactly one boolean field, `is_admin` or `disabled`. Self-modification is rejected. Disabling an account revokes stored sessions and blocks subsequent login. Household ledger data remains intact.
- `GET /admin/households?q=&page=1`: household names and member/chore/expense counts. Does not return household invitation codes or ledger details.
- `PATCH /admin/households/:id`: `{name}` renames a household.
- `POST /admin/households/:id/rotate-invite`: replaces the invite code; members get the replacement through their Household view.
- `GET /admin/audit?page=1`: most recent management operations, actors, targets, and before/after changes. Invitation secrets are excluded from audit entries.

Writes and audit entries commit atomically. Permission/status changes are serialized and the acting admin is rechecked inside the transaction. Self-demotion and self-disable are rejected; an active administrator must remain.

### Registration policy and extended administration

- `GET /auth/registration` is public and returns `registration_enabled` and `allowed_email_domains`. Registration checks the stored policy again inside its database transaction. Domain checks are case-insensitive exact matches; the normalized email domain must equal a listed domain. Empty lists allow every domain. Pausing registration does not block existing accounts from logging in. This does not verify email ownership.
- `GET/PATCH /admin/settings` reads/updates those same fields. Domain lists accept up to 50 valid domains; updates and audit entries are atomic.
- `PATCH /admin/users/:id/profile`: `{name,email,current_password}` updates display name/login email. Email uniqueness is enforced. An email change revokes all sessions. The registration domain policy does not restrict administrator edits.
- `POST /admin/users/:id/password`: `{password,current_password}` sets a new login password with the existing password policy and hashing. All target sessions are revoked; no password/hash is included in audit logs.
- `POST /admin/users/:id/revoke-sessions`: `{current_password}` revokes every target session without changing the password.
- `GET /admin/users/:id/impact` lists the target and counts of chores, expenses, and repayments that deletion affects.
- `DELETE /admin/users/:id`: `{confirmation: targetEmail,current_password}` permanently removes the account and its sessions. It also removes chores assigned/created/completed by that account, expenses paid/created by or split with it (entire expense records including all shares), and repayments involving/created by it. Remaining balances are recalculated from the remaining ledger. Unrelated expenses remain. Self-deletion is prohibited; an active admin is retained. Historic audit entries retain target IDs; deleted actors become anonymous null references.
- `GET /admin/households/:id/impact` lists the household and affected record/member counts.
- `DELETE /admin/households/:id`: `{confirmation: householdName,current_password}` dissolves it atomically: clears users' membership, removes all its chores, expenses/shares, and repayments, then removes the household. Member accounts remain usable and can join/create another household.

Sensitive operations require the acting administrator's current password and are rate-limited. The UI requires typed confirmation for permanent deletion/dissolution and shows affected counts before proceeding. Counts are a preview; the transaction removes the target's associated records present when it executes. No restore endpoint is provided; recovery requires a pre-operation database backup. Account/session version checks prevent revoked sessions from becoming valid again even if an in-flight request writes an older session. On self email/password/session changes, the UI returns to login.
