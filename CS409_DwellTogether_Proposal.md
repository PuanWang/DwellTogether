> Implementation note (2026-10-28): This is the original proposal. The project owner later approved the expanded v2 collaboration, moderation and confirmation workflows documented in `docs/API.md` and `docs/UPGRADE_V2.md`. Original scope statements below are retained for traceability.

# DwellTogether: A Lightweight Roommate Coordination Web App

CS 409 Final Project Proposal \| October 27, 2026

**Team Name:** Team DwellTogether (proposed)

## Team Members and Proposed Roles

| Member | NetID | Primary responsibility |
| :---- | :---- | :---- |
| Puan Wang | \[puanw2\] | UX research, interaction design, and visual design |
| Jianhao Yu | \[jy108\] | Responsive frontend, dashboard, and shared UI components |
| Haoming Qin | \[hqin11\] | Chore management interface and workflow integration |
| Cedar Huang | \[mengyun4\] | JavaScript backend, authentication, and household access control |
| Zihao Chen | \[zihaoc11\] | Database, expense calculations, and deployment coordination |

All members will also contribute to testing, integration, design revisions, and the final demonstration.

## 1\. Problem Statement \+ Motivation

Student roommates need to coordinate cleaning and shared purchases. A move-in agreement establishes expectations but does not provide an ongoing record of responsibilities, deadlines, or completed work. Initial arrangements can therefore become difficult to track.

The idea for DwellTogether comes from one team member's experience living in the University of Illinois Chicago's Single Student Residence (SSR). In this shared living environment, roommates need to clean common areas and purchase supplies such as toilet paper, hand soap, paper towels, and trash bags, as well as occasional shared items such as trash cans. Roommates sign an agreement before moving in, but the arrangements are not always remembered during everyday life. This experience motivated us to explore a practical way to keep shared responsibilities visible.

DwellTogether will turn household arrangements into shared, trackable tasks and help roommates manage shared purchase expenses. Our goal is to help roommates answer: "What do I need to do?" and "What do I owe, or what am I owed?"

## 2\. User Problems We Are Solving

Our primary users are students who already live together and share common spaces and household expenses.

- **Agreements lose visibility:** Move-in arrangements are not consistently visible during daily routines. DwellTogether will represent agreed responsibilities as shared tasks.  
- **Current responsibility is unclear:** Roommates may not know who is responsible for a particular chore or when it should be completed. Each task will identify an assignee and a due date.  
- **Completion is difficult to track:** Roommates may need to ask whether someone has cleaned a shared area or bought supplies. A shared task status and completion record will make this information available.  
- **Shared purchases require coordination:** When one person pays, the household needs a record of the amount, payer, participants, and individual shares. DwellTogether will keep these records together and display outstanding balances.

## 3\. Basic Interactions the App Will Support

1. **Sign up and join a household.** Users will register, log in, create a household, or join an existing household through an invitation code. Only household members will be able to access its chores and expense records.  
2. **Check a personal dashboard.** After logging in, users will see their upcoming and overdue chores, their outstanding balance, and clear actions to add a chore or record an expense.  
3. **Assign and complete chores.** Users will create a task with a title, assignee, and due date, with optional notes. Members will view household tasks, update assignments or dates, and mark tasks complete. A completion can be corrected if recorded by mistake.  
4. **Record and split shared expenses.** Users will enter a description, amount, payer, and participating household members. The person creating the expense can split it equally or specify how much each participant should pay, then review the amounts before saving.  
5. **Review balances and record repayments.** Members will review expense details and outstanding amounts. They will be able to record a repayment made outside the app so balances remain useful over time. DwellTogether will record these payments rather than transfer money.

**Example workflow:** A roommate creates a task to buy trash bags and assigns it to another household member. That member sees it on the dashboard, buys the supplies, and marks the task complete. They then record the expense and each participant's share. Roommates can review what they owe and record repayments when made.

## 4\. Other Apps That Are Similar

**Splitwise** helps groups record shared expenses, track balances, split costs equally or unequally, and record repayments. It is a relevant reference for DwellTogether's expense workflow. Our proposed scope also includes assigning and tracking household chores. Source: [Splitwise official website](https://www.splitwise.com/).

**Sweepy** focuses on cleaning routines, with cleanliness indicators, automatic cleaning schedules, shared workloads, and a leaderboard. It is a relevant reference for household task coordination. DwellTogether will emphasize manually assigned responsibilities alongside shared purchase records. Source: [Sweepy official website](https://sweepy.com/).

**Flatastic** combines cleaning schedules, shared shopping lists, expenses, and a pinboard for household communication. It is our closest comparison because it already brings household tasks and financial coordination into one application. Source: [Flatastic official website](https://www.flatastic-app.com/en/).

## 5\. How Our App Is Different

DwellTogether will be a focused alternative for student roommates, with a deliberately narrower scope than Flatastic. Our initial version will concentrate on chore assignment and shared expense management. It will not include a separate shopping-list system, communication pinboard, points, or automated cleaning schedules. A purchase that needs an assignee can instead be represented as an ordinary task.

The main design emphasis will be the individual roommate's next action. The dashboard will prioritize assigned tasks and balances, while short forms will ask only for information needed to complete each workflow. Expense previews and labels such as "You owe \$4" will explain the result before and after saving. Household views will provide the context needed to understand who is responsible and who paid.

Here, "lightweight" means a smaller feature set and limited setup requirements. It is a design goal, not a claim of faster performance or proven superior usability. We do not claim that combining chores and expenses is unique.

## 6\. Proposed Implementation

We propose a responsive React frontend, a JavaScript backend using Node.js and Express, a RESTful API, and a PostgreSQL database. The database will persist users, households, memberships, chores, expenses, expense shares, and repayment records. Authentication will support login and logout, and backend access checks will restrict household data to its members.