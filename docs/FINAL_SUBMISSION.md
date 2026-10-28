# CS 409 final delivery checklist

The referenced course requirements specify a database-backed web app with frontend, REST API, JavaScript backend, authentication, responsive design, and heuristic evaluation followed by at least one revision.

## Implementation

- [x] React frontend and responsive layouts.
- [x] JavaScript / Express backend and REST endpoints.
- [x] PostgreSQL database with persistent sessions and business records.
- [x] Signup, login, logout, and household authorization.
- [x] All Proposal interactions: invitation joining, dashboard, chores, equal/custom expenses, balances, repayments.
- [x] Hosted application: https://dwelltogether.bloomintoyou.org
- [x] Setup, API, operations, and design documentation.
- [x] Automated API, monetary, and browser workflow tests.

## Team / course work still to complete

- [ ] Confirm team members, NetIDs, and the proposed division of work from the Proposal.
- [ ] Submit the Proposal as the required single PDF.
- [ ] Use the three prototype tasks in `DESIGN_AND_EVALUATION.md` for class evaluation.
- [ ] Obtain and document real peer feedback; implement and document at least one subsequent revision.
- [ ] Create/push the GitHub repository under the team's chosen account or organization.
- [ ] Grant `uiucwp` the required access; confirm the instructor's expected role because “reporter” is a GitLab role rather than GitHub's role naming.
- [ ] Record and upload a video at most three minutes long.
- [ ] Submit the repository URL, hosted URL, video URL, and design/evaluation explanation.

No remote repository was supplied, so this directory is prepared as a local Git repository without inventing a GitHub destination or publishing to an unknown account. A video script below is preparation; no recorded video or class peer evaluation is claimed.

## Video storyboard (target 2 minutes 45 seconds)

| Time      | Show                                                         | Voice-over / story                                                                                                                                         |
| --------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:20 | Login and home screen                                        | “Student roommates share a home, but a move-in agreement doesn't tell us what needs doing today. DwellTogether keeps chores and shared purchases visible.” |
| 0:20–0:45 | New member joins using an invite code                        | “Alex creates a household and shares a private code with Sam. Their household records are accessible only to its members.”                                 |
| 0:45–1:15 | Assign “Buy trash bags”; complete and demonstrate Undo       | “Each chore has a person and a date. Sam sees the next task, completes it, and can correct a mistake without losing the task.”                             |
| 1:15–1:50 | Record $10.01; show equal shares and custom split validation | “Alex records a purchase and checks everyone's exact share before saving. Custom amounts are supported when equal splitting isn't appropriate.”            |
| 1:50–2:15 | Show balance and repayment                                   | “Plain-language balances tell each roommate what they owe. Participants confirm their own shares. Once Sam pays outside the app and the recipient confirms receipt, the repayment updates the balance.”             |
| 2:15–2:35 | Phone layout and actual peer-evaluation before/after         | Explain a real observed problem, the implemented change, and how the retest went. Replace this segment with genuine evidence after evaluation.             |
| 2:35–2:45 | Dashboard                                                    | “A little less coordinating, a little more living — a focused tool for the home we share.”                                                                 |

Use fictional demo accounts in a separate household. Avoid displaying passwords, private invitation codes for real households, or personal bills in the final public recording.

## V2 scope

The owner-approved v2 adds recurring chores, comments/chat/moderation, single-use invitations, leaving households, notifications and confirmed financial workflows. See `API.md` for behavior and `VERIFICATION.md` for tested coverage. Source remains local until the owner selects/authorizes the remote push.
