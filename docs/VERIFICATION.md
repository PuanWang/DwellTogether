# Verification record

Verified October 27, 2026 (America/Chicago).

## Passed

- Production frontend build.
- 4 Node test cases: real PostgreSQL multi-user API lifecycle and isolation, exact monetary parsing, cent-preserving equal splits, and settlement invariants.
- 2 Playwright test cases: end-to-end roommate workflows and keyboard/accessibility checks.
- End-to-end coverage includes desktop and mobile accounts, household joining, chore completion/Undo/editing, equal and custom splitting, mismatched-share prevention, repayment, logout/login, and overflow checks at 375, 768, 1024, and 1440 pixels.
- Automated WCAG 2 A / AA and 2.1 AA checks passed on login, dashboard, chore dialog, and mobile household screens. This is limited automated coverage, not an accessibility certification.
- HTTPS health endpoint returned 200; HTTP redirects to HTTPS.
- Application, reverse proxy, database, and daily backup timer are active. Certificate renewal is scheduled by Certbot.
- Initial PostgreSQL custom-format backup created and its archive table of contents successfully read.

## Corrections made during verification

- Qualified the date column in the chore query to fix ambiguous SQL ordering.
- Improved supporting text contrast and text sizes based on screenshot review and measured contrast failures.
- Made a closed mobile sidebar invisible to keyboard/accessibility navigation.
- Set dialog focus to the first input after the native modal opens; verified Escape and return focus.
- Stabilized screenshots by finishing transitions and dismissing notifications before capture.

## Remaining course deliverables

Real peer heuristic evaluation and a subsequent documented revision, the team's GitHub destination and instructor access, and the final recorded video remain team deliverables. The included evaluation protocol and video storyboard prepare those steps without claiming they have happened.

## Boundaries

No real money is transferred. One household per account, USD only, and no email verification/recovery are intentional scope boundaries. Local backups do not protect against complete server loss; an off-server backup destination has not been configured. Browser coverage uses Chromium; Safari/Firefox and assistive-technology user testing remain useful follow-up checks.

## Administrator panel update — October 28, 2026

Added a protected `/admin` panel and server-side role checks. Regression tests for the existing roommate workflow, keyboard/accessibility behavior, and all four Node API/money tests passed. The dedicated administrator browser test passed after correcting a tab-switch rendering issue. It verifies registration cannot forge administrator status, normal members cannot use administrative endpoints, self-demotion/disable are rejected, disabled sessions are revoked, restore and role changes work, household rename/invitation rotation succeed, and audit entries are present. Mobile overflow and automated accessibility checks passed for the admin audit view.

Production was backed up before applying additive schema changes. The administrative page returns HTTP 200 and its API returns HTTP 401 without authentication. Initial administrator access is granted to the user-authorized registered account via the audited server CLI; no credentials are stored in source code.

## Chinese language support — October 28, 2026

Added browser-language detection and a persistent manual English/Chinese switch across the app. Browser tests passed for `zh-CN`, `zh-TW`, English defaults, explicit language override, refresh/navigation persistence, blocked storage, and form draft preservation. The Chinese flow covers login errors, account/household creation, chores, custom expense splitting, administrator household rename, translated audit action labels, unchanged user-entered text, and phone layout/accessibility. Existing English household, administrator and accessibility tests also passed. Currency remains USD; browser-native validation controls may follow the browser/OS locale.

## Extended administrator management — October 28, 2026

All six browser tests passed, including the new management workflow and the prior English/Chinese, permissions, roommate and accessibility regressions. All five Node tests passed (API lifecycle/isolation, monetary invariants, and exact domain policy normalization/matching).

The management test uses an isolated test database and synthetic accounts. It verifies signup pause in both the API and signup UI; exact domain allowlisting (rejecting suffix tricks and unlisted subdomains); unauthorized access denial; wrong admin-password rejection; profile/email uniqueness and login changes; password reset with old-password denial; session revocation; prevention of self-deletion and mismatched confirmations; hard deletion with affected shared expenses removed, unrelated expenses retained, shares removed and balances recalculated; deleted audit actors becoming anonymous; dissolution retaining member accounts without membership; audit records without plaintext passwords; and Chinese phone settings layout/accessibility.

Tests use distinct simulated client IPs to avoid unrelated suites exhausting the shared production-configured request limits. Production rate limits are not disabled for testing. Production was backed up before schema migration; no production account or household was deleted and registration defaults remain open with no domain restriction.
