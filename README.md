# DwellTogether

DwellTogether is a responsive CS 409 web app for student roommates to coordinate chores and shared expenses. It uses React, Vite, Express, and PostgreSQL.

[Open the hosted app](https://dwelltogether.bloomintoyou.org)

## Features

- Create a household and invite roommates with single-use codes.
- Assign one-time or recurring chores, rotate assignments automatically, and undo chore completion.
- Share messages and inline images in household chat and comments on completed chores.
- Preview equal or custom expense splits, confirm shares, and record repayments made outside the app.
- Use the app in English or Simplified Chinese on desktop and mobile.

## Run locally

Requires Node.js 20.19 or later and PostgreSQL 15 or later.

1. Create a PostgreSQL database and a role that owns it.
2. Run `npm ci` and copy [`.env.example`](.env.example) to `.env`. Set `DATABASE_URL` and a long, randomly generated `SESSION_SECRET`.
3. Run `node --env-file=.env server/index.js` to initialize the database schema and start the API on `127.0.0.1:3000`.
4. In a second terminal, run `npm run dev` and open [http://localhost:5173](http://localhost:5173). Set `APP_ORIGIN` in `.env` to match the browser origin if you use a different URL.

Run `npm run build` to build the frontend into `dist/`.

## Tests

Use a dedicated PostgreSQL database whose name ends in `_test` for the API and browser suites.

1. Copy `.env.example` to `.env.test`. Set the test `DATABASE_URL`, a test-only `SESSION_SECRET`, `NODE_ENV=test`, `APP_ORIGIN=http://127.0.0.1:3001`, and `PORT=3001`.
2. Run `npm run build -- --outDir /tmp/dwell-v2-dist --emptyOutDir` and set `STATIC_DIR=/tmp/dwell-v2-dist` in `.env.test`.
3. Start the test server in a separate terminal with `node --env-file=.env.test server/index.js`.
4. Run `npm test` for the Node.js suite. For browser tests, install Chromium with `npx playwright install --with-deps chromium`, then run `npm run test:browser`.

## Documentation

[REST API](docs/API.md) · [Verification](docs/VERIFICATION.md) · [Deployment configuration](deploy/)
