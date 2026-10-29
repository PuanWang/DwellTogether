# Design decisions and evaluation plan

## Product intent

DwellTogether serves student roommates who already share a home. Move-in agreements establish responsibilities; the app makes those responsibilities visible in day-to-day life. The two recurring questions are “What do I need to do?” and “What do I owe, or what am I owed?” The interface supports English and Simplified Chinese, using a USD ledger for the proposed student housing scenario.

The initial implementation focused on membership, chores and shared costs. The owner-approved v2 scope adds expiring invitations, recurring chores, notifications, chat/comments, moderation and bilateral financial confirmation. Shopping remains an ordinary chore; there is no separate inventory, gamification or payment gateway. The original proposal remains a historical planning document.

## Design choices

| Choice                                   | Why it helps                                                                                                                                   |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Personal dashboard first                 | Shows assigned open chores and the user's balance without requiring them to inspect everyone else's activity.                                  |
| Plain-language balances                  | “You owe your household” / “Your household owes you” eliminates reliance on plus/minus signs or color alone.                                   |
| Explicit completion with Undo and reopen | Reduces fear of accidental completion and keeps shared status correct. Completion timestamp and acting member are visible in completed chores. |
| Split preview                            | Participants and their exact shares are visible before saving; custom totals must match. Rounding is explained.                                |
| Repayment warning                        | Explains that the record represents a payment made elsewhere; the app never transfers money.                                                   |
| Warm white, charcoal and terracotta | Gives daily household coordination a warm tone while reserving stronger contrast for actions, amounts and status. |
| Short forms and empty states             | Introduce the next step without creating fake tasks or seeded production expenses.                                                             |
| Responsive navigation | Desktop uses a sidebar; phones expose Today, Chores, Ledger, Chat and Our home in a persistent bottom bar. Notifications remain in the header. |
| Household permission checks              | Prevents invitation outsiders from reading or altering another household's chores or ledger.                                                   |
| Dollar amounts stored as cents           | Ensures splitting and repayments do not introduce floating-point discrepancies.                                                                |

## Three interactive prototypes / evaluation tasks

The hosted application is a working digital prototype for the three required interactions. Use an evaluation household and fictional data; do not reuse real roommates' balances.

1. **Join a household:** Register a new account, obtain the evaluator's invitation code, join, and identify the household's members. Observe whether the distinction between create and join is clear.
2. **Coordinate a chore:** Add “Buy trash bags,” assign it to another test roommate, choose a date, then complete it from the assignee's account. Ask the participant to correct an accidental completion. Observe discoverability and status feedback.
3. **Record a purchase:** Record $10.01 paid by one roommate and split among participants. Ask participants to explain their shares before saving. Try a custom split with an incorrect sum, correct it, then record an external repayment and explain the new balance.

Optional: repeat task 3 at a 375-pixel phone width and using the keyboard only.

## Peer heuristic evaluation — NOT YET COMPLETED

The course requires evaluation with other students and at least one revision. Automated tests and this implementation review do not substitute for peer evaluation. No peer feedback, participant identity, or success rate has been invented.

Suggested session: 20–30 minutes per group. Tell evaluators the scenario, let them operate without coaching, ask them to think aloud, and record issues against Nielsen's heuristics: visibility of system status; match with the real world; user control and freedom; consistency; error prevention; recognition rather than recall; efficiency; minimalist design; error recovery; help/documentation. Use severity 0–4 and record observed behavior separately from interpretation.

| Evaluator / date          | Task | Observed issue and evidence | Heuristic | Severity | Proposed revision | Before/after evidence | Retest result |
| ------------------------- | ---- | --------------------------- | --------- | -------- | ----------------- | --------------------- | ------------- |
| Pending real peer session |      |                             |           |          |                   |                       |               |

After the class session, prioritize at least one issue, implement a revision, capture before/after screenshots, and ask a peer to repeat the affected task. Include this actual evidence in the final explanation and video.

## Implementation review and revisions

During initial desktop/phone screenshot review, the supporting labels and row text were too small and low contrast. The interface was revised to increase row titles, metadata, explanatory text, and relevant button text, darken supporting text, enlarge phone checkbox and action targets, and hide the off-canvas navigation from keyboard/accessibility navigation when closed. This is an internal implementation review, not a claim of peer evaluation.

The first phone test screenshot was captured during the closing menu transition. Screenshot capture now disables animation and verifies the menu has closed; this fixes test evidence rather than changing a completed interaction.

## Verification evidence

- Monetary tests cover exact decimal parsing, invalid monetary forms, uneven splits, small amounts, and net transfer invariants.
- Real PostgreSQL API tests cover two members and an outsider, join codes, chore completion/reopen, expense splits, repayment zeroing, invalid dates, permissions, origin protection, and logout/login.
- Playwright browser tests cover registration, creation/joining, chore editing/completion/Undo, equal and custom splits, preview validation, repayment recording, login persistence, and horizontal overflow at four widths.
- Keyboard and automated accessibility checks exercise dialogs and responsive navigation. Automated checks are a useful screen, not proof of universal usability.

Screenshots in this directory are synthetic test data. `desktop-overview.png` and `mobile-overview.png` show the implemented responsive dashboard.

## V2 evaluation extension

Observe these additional tasks using independent test accounts:

1. Generate a two-hour invitation; redeem once; confirm the creator can identify redemption and revoke another unused code.
2. Create a chore every two weeks; complete one occurrence, leave an anonymous comment, then distinguish editing one occurrence from the future schedule.
3. Submit an expense for three people; one accepts and one rejects. Explain why only the accepted share becomes debt and why the rejected share is not redistributed.
4. Submit a partial external payment; explain why it remains pending until the recipient accepts it. Follow both events in permanent history.
5. Report a chat message; an administrator identifies the author, hides it with a reason and resolves the report. Verify the original identity stays hidden in the member view.
6. Leave with an unsettled balance; locate historical settlements and verify former household chat is inaccessible.

New screens share typography, buttons and the warm neutral palette. Financial confirmations intentionally require explicit action. Notification read status is separate from permanent financial/audit records. The product states the administrator exception to anonymity before posting. Automated tests cannot establish ease of use; peer observations, heuristic evaluation and course recordings still require actual participants.


## Mobile-first interface refresh

The home screen prioritizes outstanding financial confirmations and assigned chores. Incoming and outgoing direct debts are shown separately, so an equal total does not imply that everyone is settled. Confirming an expense or payment in the ledger refreshes the home data immediately. The ledger offers an explicit review filter, transaction cards, textual status indicators and expandable balance rules; no financial API or accounting rules changed.

A shared visual layer in `src/design.css` applies warm white surfaces, charcoal text, terracotta actions, consistent spacing and larger type across member, authentication and administrator screens. `src/Dashboard.jsx` contains the home layout. On mobile, language and account controls live in Our home. Chat uses message bubbles and a viewport-sized workspace so the composer stays above navigation; readers who scroll up are not pulled down by polling.

`tests/browser/design.spec.js` covers equal incoming/outgoing debts, pending expense/payment review, immediate home synchronization, Chinese/English navigation, visible mobile actions, chat sending, widths from 320 to 1440 pixels and automated accessibility scans of populated screens. It uses only the dedicated local test service and fictional accounts. Updated references are `redesigned-desktop.png`, `redesigned-mobile.png`, `redesigned-ledger.png` and `redesigned-chat.png`. These checks are implementation evidence, not a replacement for peer usability evaluation or a physical-device keyboard test.
