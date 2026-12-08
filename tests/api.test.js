import { randomUUID } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { generate, generateDue, tx } from "../server/domain.js";
process.loadEnvFile(".env.test");
if (!new URL(process.env.DATABASE_URL).pathname.endsWith("_test"))
  throw Error("Dedicated test database required");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const base = process.env.TEST_URL || "http://127.0.0.1:3001";
let clientIndex = 0;
function client() {
  let cookie = "";
  const ip = "198.51.100." + ++clientIndex;
  return async (path, method = "GET", body, expected = 200, headers = {}) => {
    const r = await fetch(base + "/api" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Dwell-Request": "1",
        "X-Forwarded-For": ip,
        cookie,
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.headers.get("set-cookie"))
      cookie = r.headers.get("set-cookie").split(";")[0];
    const data = await r.json();
    if (expected !== null)
      assert.equal(
        r.status,
        expected,
        method + " " + path + ": " + JSON.stringify(data),
      );
    return expected === null ? { status: r.status, data } : data;
  };
}
const password = "test-v2-password-123";
test("v2 transactional workflows, isolation, moderation, recurrence and retained history", async (t) => {
  const a = client(),
    b = client(),
    c = client(),
    outside = client(),
    admin = client(),
    suffix = Date.now();
  let A, B, C, H, ADMIN, expense, payment, chore;
  const register = async (call, name) =>
    (
      await call(
        "/auth/register",
        "POST",
        { name, email: `${name}-${suffix}@test.invalid`, password },
        201,
      )
    ).user;
  try {
    await t.test(
      "registration, current administrator and single use invite concurrency",
      async () => {
        await pool.query(
          "UPDATE site_settings SET registration_enabled=true,allowed_email_domains='{}'",
        );
        A = await register(a, "Alice");
        B = await register(b, "Bob");
        C = await register(c, "Cam");
        await register(outside, "Eve");
        ADMIN = await register(admin, "Administrator");
        await pool.query("UPDATE users SET is_admin=true WHERE id=$1", [
          ADMIN.id,
        ]);
        await a("/admin/users", "GET", null, 403);
        H = await a("/households", "POST", { name: "V2 test" }, 201);
        const inv = await a("/invitations", "POST", { hours: 1 }, 201);
        const results = await Promise.all([
          b("/households/join", "POST", { code: inv.code }, null),
          c("/households/join", "POST", { code: inv.code }, null),
        ]);
        assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
        const loser = results[0].status === 200 ? c : b;
        const inv2 = await a("/invitations", "POST", { hours: 24 }, 201);
        await loser("/households/join", "POST", { code: inv2.code });
        const history = await a("/invitations");
        assert.ok(history.every((i) => i.used_by && i.used_at));
        assert.ok(
          (await b("/notifications")).items.some(
            (n) => n.kind === "member.joined",
          ),
        );
        const unused = await a("/invitations", "POST", { hours: 1 }, 201);
        await b("/invitations/" + unused.id, "DELETE", null, 409);
        await a("/invitations/" + unused.id, "DELETE");
        await outside("/households/join", "POST", { code: unused.code }, 409);
        const expired = await a("/invitations", "POST", { hours: 1 }, 201);
        await pool.query(
          "UPDATE invitations SET expires_at=now()-interval '1 second' WHERE id=$1",
          [expired.id],
        );
        await outside("/households/join", "POST", { code: expired.code }, 409);
        await outside(
          "/households",
          "POST",
          { name: "Private other home" },
          201,
        );
      },
    );
    await t.test(
      "per-share decisions, direct pairs, exact cents, rejected and withdrawn shares",
      async () => {
        expense = await a(
          "/expenses",
          "POST",
          {
            household_id: H.id,
            title: "Supplies",
            amount: "30.01",
            payer_id: A.id,
            split_mode: "equal",
            shares: [A, B, C].map((u) => ({ user_id: u.id })),
          },
          201,
        );
        assert.deepEqual((await b("/ledger")).transfers, []);
        await outside(
          "/expenses/" + expense.id + "/decision",
          "POST",
          { accept: true },
          409,
        );
        await b("/expenses/" + expense.id + "/decision", "POST", {
          accept: true,
        });
        await b(
          "/expenses/" + expense.id + "/decision",
          "POST",
          { accept: true },
          409,
        );
        await c(
          "/expenses/" + expense.id + "/decision",
          "POST",
          { accept: false },
          400,
        );
        await c("/expenses/" + expense.id + "/decision", "POST", {
          accept: false,
          reason: "Not mine",
        });
        let l = await a("/ledger");
        assert.deepEqual(l.transfers, [
          { from_id: B.id, to_id: A.id, amount: 1000 },
        ]);
        assert.equal(
          l.expenses[0].shares.find((s) => s.user_id === A.id).amount,
          1001,
        );
        const cb = await b(
          "/expenses",
          "POST",
          {
            household_id: H.id,
            title: "Other purchase",
            amount: "4",
            payer_id: B.id,
            split_mode: "custom",
            shares: [{ user_id: C.id, amount: "4" }],
          },
          201,
        );
        await c("/expenses/" + cb.id + "/decision", "POST", { accept: true });
        const house = await a("/household");
        assert.ok(
          house.transfers.some(
            (p) => p.from_id === C.id && p.to_id === B.id && p.amount === 400,
          ),
        );
        assert.ok(
          !house.transfers.some((p) => p.from_id === C.id && p.to_id === A.id),
        );
        const pending = await a(
          "/expenses",
          "POST",
          {
            household_id: H.id,
            title: "Withdraw",
            amount: "2",
            payer_id: A.id,
            split_mode: "equal",
            shares: [{ user_id: B.id }, { user_id: C.id }],
          },
          201,
        );
        await b("/expenses/" + pending.id + "/decision", "POST", {
          accept: true,
        });
        await a("/expenses/" + pending.id + "/withdraw", "POST");
        await c(
          "/expenses/" + pending.id + "/decision",
          "POST",
          { accept: true },
          409,
        );
        await a("/expenses/" + expense.id, "DELETE", null, 403);
        await b(
          "/expenses",
          "POST",
          {
            household_id: H.id,
            title: "Pretend payer",
            amount: "1",
            payer_id: A.id,
            split_mode: "equal",
            shares: [{ user_id: B.id }],
          },
          400,
        );
      },
    );
    await t.test(
      "only payer submits, concurrent pending payments reserve balance, recipient confirms",
      async () => {
        await a(
          "/repayments",
          "POST",
          { from_id: B.id, to_id: A.id, household_id: H.id, amount: "11" },
          400,
        );
        const body = {
          from_id: B.id,
          to_id: A.id,
          household_id: H.id,
          amount: "7",
        };
        const results = await Promise.all([
          b("/repayments", "POST", body, null),
          b("/repayments", "POST", body, null),
        ]);
        assert.deepEqual(results.map((r) => r.status).sort(), [201, 400]);
        payment = results.find((r) => r.status === 201).data;
        assert.equal(
          (await b("/ledger")).transfers.find((p) => p.to_id === A.id).amount,
          1100,
        );
        await b(
          "/repayments/" + payment.id + "/decision",
          "POST",
          { accept: true },
          409,
        );
        await outside(
          "/repayments/" + payment.id + "/decision",
          "POST",
          { accept: true },
          409,
        );
        await a("/repayments/" + payment.id + "/decision", "POST", {
          accept: false,
          reason: "Not received",
        });
        assert.equal(
          (await b("/ledger")).transfers.find((p) => p.to_id === A.id).amount,
          1100,
        );
        payment = await b(
          "/repayments",
          "POST",
          { ...body, amount: "3.25" },
          201,
        );
        await a("/repayments/" + payment.id + "/decision", "POST", {
          accept: true,
        });
        await a(
          "/repayments/" + payment.id + "/decision",
          "POST",
          { accept: true },
          409,
        );
        assert.equal(
          (await b("/ledger")).transfers.find((p) => p.to_id === A.id).amount,
          775,
        );
        await b("/repayments/" + payment.id, "DELETE", null, 403);
        assert.ok(
          (await b("/notifications")).items.some(
            (n) => n.kind === "payment.accepted",
          ),
        );
      },
    );
    await t.test(
      "recurring instances idempotent, chore notifications, completed comments and anonymous isolation",
      async () => {
        chore = await a(
          "/chores",
          "POST",
          {
            title: "Trash every two weeks",
            due_date: "2026-11-01",
            assignee_id: B.id,
            every_weeks: 2,
          },
          201,
        );
        await outside("/chores/" + chore.id, "PATCH", { completed: true }, 404);
        await b(
          "/messages",
          "POST",
          { household_id: H.id, chore_id: chore.id, body: "Too early" },
          400,
        );
        await pool.query(
          "UPDATE chore_series SET next_due=(now() AT TIME ZONE 'America/Chicago')::date-14 WHERE id=$1",
          [chore.series_id],
        );
        await tx(pool, generate);
        const first = (
          await pool.query(
            "SELECT count(*)::int n FROM chores WHERE series_id=$1",
            [chore.series_id],
          )
        ).rows[0].n;
        await tx(pool, generate);
        assert.equal(
          (
            await pool.query(
              "SELECT count(*)::int n FROM chores WHERE series_id=$1",
              [chore.series_id],
            )
          ).rows[0].n,
          first,
        );
        assert.equal(first, 3);
        await b("/chores/" + chore.id, "PATCH", { completed: true });
        const m = await b(
          "/messages",
          "POST",
          {
            household_id: H.id,
            chore_id: chore.id,
            body: "很干净 👏",
            anonymous: true,
          },
          201,
        );
        const messages = await a("/messages?chore_id=" + chore.id);
        assert.equal(messages.items[0].author_id, null);
        assert.equal(messages.items[0].author_name, null);
        assert.equal(messages.items[0].mine, false);
        assert.equal(messages.items[0].body, "很干净 👏");
        await outside("/messages?chore_id=" + chore.id, "GET", null, 404);
        await outside(
          "/messages/" + m.id + "/report",
          "POST",
          { reason: "intrusion" },
          404,
        );
        await a(
          "/messages/" + m.id + "/report",
          "POST",
          { reason: "Review this" },
          201,
        );
        await a(
          "/messages/" + m.id + "/report",
          "POST",
          { reason: "Again" },
          409,
        );
        const report = (await admin("/admin/reports")).items.find(
          (r) => r.message_id === m.id,
        );
        assert.equal(report.author_id, B.id);
        assert.equal(report.snapshot, "很干净 👏");
        const inspected = await admin(
          "/admin/community/messages?household_id=" + H.id,
        );
        assert.equal(
          inspected.items.find((x) => x.id === m.id).author_id,
          B.id,
        );
        await admin("/admin/messages/" + m.id + "/hide", "POST", {
          reason: "Moderated",
        });
        assert.equal(
          (await a("/messages?chore_id=" + chore.id)).items[0].body,
          "",
        );
        await admin("/admin/reports/" + report.id, "PATCH", {
          status: "resolved",
          reason: "Hidden",
        });
        await admin("/admin/users/" + B.id + "/mute", "POST", {
          hours: 1,
          reason: "Spam",
        });
        await b(
          "/messages",
          "POST",
          { household_id: H.id, body: "Muted" },
          403,
        );
        await admin("/admin/users/" + B.id + "/mute", "POST", {
          hours: 0,
          reason: "Resolved",
        });
        await b(
          "/messages",
          "POST",
          { household_id: H.id, body: "😀".repeat(1000), anonymous: true },
          201,
        );
        await b(
          "/messages",
          "POST",
          { household_id: H.id, body: "😀".repeat(1001) },
          400,
        );
        assert.ok((await a("/chat/unread?after=0")).count > 0);
        await a("/chores/" + chore.id, "PATCH", {
          title: "New trash",
          due_date: "2026-11-03",
          assignee_id: B.id,
          every_weeks: 3,
          scope: "future",
        });
        await a("/series/" + chore.series_id, "PATCH", { active: false });
        await a("/series/" + chore.series_id, "PATCH", { active: true });
        const ns = (await a("/notifications")).items;
        assert.ok(ns.some((n) => n.kind === "chore.completed"));
        assert.ok(ns.some((n) => n.kind === "chore.updated"));
        await a("/notifications/read", "POST", {});
        assert.equal((await a("/notifications")).unread, 0);
      },
    );
    await t.test(
      "daily recurrence, unit changes, validation and generation",
      async () => {
        const body = {
          title: "Water plants",
          assignee_id: A.id,
          due_date: "2096-02-28",
        };
        const daily = await a(
          "/chores",
          "POST",
          { ...body, every_days: 2 },
          201,
        );
        const readSeries = async () =>
          (
            await pool.query(
              "SELECT *,next_due::text FROM chore_series WHERE id=$1",
              [daily.series_id],
            )
          ).rows[0];
        let schedule = await readSeries();
        assert.equal(schedule.every_days, 2);
        assert.equal(schedule.every_weeks, null);
        assert.equal(schedule.next_due, "2096-03-01");
        for (const every_days of [-1, 1.5, 366, "abc", "", true]) {
          await a("/chores", "POST", { ...body, every_days }, 400);
          await a(
            "/series/" + daily.series_id,
            "PATCH",
            {
              ...body,
              next_due: body.due_date,
              every_days,
            },
            400,
          );
        }
        await a(
          "/chores",
          "POST",
          { ...body, every_days: 2, every_weeks: 1 },
          400,
        );
        const once = await a(
          "/chores",
          "POST",
          { ...body, every_days: 0 },
          201,
        );
        assert.equal(once.series_id, null);
        await a(
          "/chores/" + daily.id,
          "PATCH",
          {
            ...body,
            scope: "future",
            every_days: 0,
          },
          400,
        );
        await a(
          "/series/" + daily.series_id,
          "PATCH",
          {
            ...body,
            next_due: body.due_date,
            every_days: 0,
          },
          400,
        );
        await a("/chores/" + daily.id, "PATCH", {
          ...body,
          scope: "this",
          every_weeks: 3,
        });
        assert.equal((await readSeries()).every_days, 2);
        await a("/chores/" + daily.id, "PATCH", {
          ...body,
          scope: "future",
          every_weeks: 3,
        });
        schedule = await readSeries();
        assert.equal(schedule.every_days, null);
        assert.equal(schedule.every_weeks, 3);
        assert.equal(schedule.next_due, "2096-03-20");
        await a("/chores/" + daily.id, "PATCH", {
          ...body,
          scope: "future",
          every_days: 1,
        });
        assert.equal((await readSeries()).next_due, "2096-02-29");
        await a("/series/" + daily.series_id, "PATCH", {
          ...body,
          next_due: "2096-12-31",
          every_weeks: 2,
        });
        assert.equal((await readSeries()).every_days, null);
        await a("/series/" + daily.series_id, "PATCH", {
          ...body,
          next_due: "2096-12-31",
          every_days: 3,
        });
        schedule = await readSeries();
        assert.equal(schedule.every_days, 3);
        assert.equal(schedule.every_weeks, null);
        assert.equal(schedule.next_due, "2096-12-31");
        const {
          rows: [dates],
        } = await pool.query(
          "SELECT ((now() AT TIME ZONE 'America/Chicago')::date-6)::text AS start, ((now() AT TIME ZONE 'America/Chicago')::date+3)::text AS next",
        );
        await pool.query("UPDATE chore_series SET next_due=$1 WHERE id=$2", [
          dates.start,
          daily.series_id,
        ]);
        await a("/series/" + daily.series_id, "PATCH", { active: false });
        await tx(pool, generate);
        assert.equal((await readSeries()).next_due, dates.start);
        await a("/series/" + daily.series_id, "PATCH", { active: true });
        await tx(pool, generate);
        await tx(pool, generate);
        const instances = (
          await pool.query(
            "SELECT occurrence_date::text FROM chores WHERE series_id=$1 AND id<>$2 ORDER BY occurrence_date",
            [daily.series_id, daily.id],
          )
        ).rows;
        assert.equal(instances.length, 3);
        assert.equal(instances[0].occurrence_date, dates.start);
        for (let i = 1; i < instances.length; i++)
          assert.equal(
            Date.parse(instances[i].occurrence_date) -
              Date.parse(instances[i - 1].occurrence_date),
            3 * 86400000,
          );
        assert.equal((await readSeries()).next_due, dates.next);
        await a("/chores/" + daily.id + "?scope=future", "DELETE");
        assert.equal((await readSeries()).active, false);
      },
    );
    await t.test(
      "round-robin chores preserve turns across catch-up, edits and membership changes",
      async () => {
        const x = client(),
          y = client(),
          z = client(),
          newcomer = client();
        const X = await register(x, "RotationA");
        const Y = await register(y, "RotationB");
        const Z = await register(z, "RotationC");
        await x("/households", "POST", { name: "Rotation home" }, 201);
        for (const call of [y, z]) {
          const invitation = await x("/invitations", "POST", { hours: 1 }, 201);
          await call("/households/join", "POST", { code: invitation.code });
        }
        const body = {
          title: "Daily trash rotation",
          due_date: "2096-01-01",
          assignee_id: X.id,
          every_days: 1,
          assignment_mode: "rotation",
        };
        for (const invalid of [
          { every_days: 0 },
          { assignee_id: null },
          { assignee_id: A.id },
          { assignment_mode: "random" },
        ])
          await x("/chores", "POST", { ...body, ...invalid }, 400);
        const first = await x("/chores", "POST", body, 201);
        const sid = first.series_id;
        const schedule = async () =>
          (
            await pool.query(
              "SELECT *,next_due::text FROM chore_series WHERE id=$1",
              [sid],
            )
          ).rows[0];
        const occurrences = async () =>
          (
            await pool.query(
              "SELECT id,assignee_id,occurrence_date::text FROM chores WHERE series_id=$1 AND id<>$2 ORDER BY occurrence_date",
              [sid, first.id],
            )
          ).rows;
        assert.equal(first.assignee_id, X.id);
        assert.equal((await schedule()).assignee_id, Y.id);
        assert.equal((await schedule()).assignment_mode, "rotation");
        await outside("/series/" + sid, "PATCH", { active: false }, 404);
        await pool.query(
          "UPDATE chore_series SET next_due=(now() AT TIME ZONE 'America/Chicago')::date-3 WHERE id=$1",
          [sid],
        );
        await Promise.all([tx(pool, generate), tx(pool, generate)]);
        const generated = await occurrences();
        assert.deepEqual(
          generated.map((c) => c.assignee_id),
          [Y.id, Z.id, X.id, Y.id],
        );
        assert.equal((await schedule()).assignee_id, Z.id);
        await tx(pool, generate);
        assert.deepEqual(await occurrences(), generated);
        // Replaying an already generated date must not consume another turn.
        await pool.query(
          "UPDATE chore_series SET next_due=(now() AT TIME ZONE 'America/Chicago')::date WHERE id=$1",
          [sid],
        );
        await tx(pool, generate);
        assert.equal((await schedule()).assignee_id, Z.id);
        await x("/chores/" + first.id, "PATCH", { completed: true });
        await x("/chores/" + first.id, "PATCH", { completed: false });
        assert.equal((await schedule()).assignee_id, Z.id);
        await x("/chores/" + first.id, "PATCH", {
          ...body,
          assignee_id: Z.id,
          scope: "this",
          assignment_mode: "fixed",
        });
        assert.equal((await schedule()).assignment_mode, "rotation");
        assert.equal((await schedule()).assignee_id, Z.id);
        const { assignment_mode, ...legacyBody } = body;
        await x("/chores/" + first.id, "PATCH", {
          ...legacyBody,
          assignee_id: Y.id,
          scope: "future",
        });
        assert.equal((await schedule()).assignment_mode, "rotation");
        assert.equal((await schedule()).assignee_id, Z.id);
        const edit = { ...body, next_due: "2096-01-02" };
        await x("/series/" + sid, "PATCH", {
          ...edit,
          assignment_mode: "fixed",
        });
        assert.equal((await schedule()).assignment_mode, "fixed");
        assert.equal((await schedule()).assignee_id, X.id);
        await x("/series/" + sid, "PATCH", { ...edit, assignee_id: Y.id });
        assert.equal((await schedule()).assignee_id, Y.id);
        await x("/series/" + sid, "PATCH", { ...edit, assignee_id: A.id }, 400);
        await x("/series/" + sid, "PATCH", { active: false });
        await tx(pool, generate);
        assert.equal((await schedule()).assignee_id, Y.id);
        await x("/series/" + sid, "PATCH", { active: true });
        assert.equal((await schedule()).assignee_id, Y.id);
        // Keep a completed occurrence as evidence that leaving preserves history.
        await x("/chores/" + first.id, "PATCH", { completed: true });
        await y("/household/leave", "POST");
        assert.equal((await schedule()).assignee_id, Z.id);
        assert.equal((await schedule()).active, true);
        assert.equal(
          (
            await pool.query("SELECT assignee_id FROM chores WHERE id=$1", [
              first.id,
            ])
          ).rows[0].assignee_id,
          Y.id,
        );
        await pool.query("UPDATE users SET disabled=true WHERE id=$1", [Z.id]);
        // A fresh series isolates the next generated date from the earlier catch-up.
        const solo = await x(
          "/chores",
          "POST",
          { ...body, title: "Available roommate" },
          201,
        );
        assert.equal(
          (
            await pool.query(
              "SELECT assignee_id FROM chore_series WHERE id=$1",
              [solo.series_id],
            )
          ).rows[0].assignee_id,
          X.id,
        );
        await pool.query(
          "UPDATE chore_series SET next_due=(now() AT TIME ZONE 'America/Chicago')::date WHERE id=$1",
          [solo.series_id],
        );
        await tx(pool, generate);
        assert.deepEqual(
          (
            await pool.query(
              "SELECT assignee_id FROM chores WHERE series_id=$1",
              [solo.series_id],
            )
          ).rows.map((c) => c.assignee_id),
          [X.id, X.id],
        );
        const N = await register(newcomer, "RotationNew");
        const invite = await x("/invitations", "POST", { hours: 1 }, 201);
        await newcomer("/households/join", "POST", { code: invite.code });
        const joined = await x(
          "/chores",
          "POST",
          { ...body, title: "New member rotation" },
          201,
        );
        assert.equal(
          (
            await pool.query(
              "SELECT assignee_id FROM chore_series WHERE id=$1",
              [joined.series_id],
            )
          ).rows[0].assignee_id,
          N.id,
        );
        await x("/series/" + sid, "PATCH", { active: false });
        await x("/series/" + sid, "PATCH", { active: true });
        assert.equal((await schedule()).assignee_id, N.id); // disabled Z skipped
        await pool.query(
          "UPDATE users SET disabled=true WHERE id=ANY($1::int[])",
          [[X.id, N.id]],
        );
        await pool.query(
          "UPDATE chore_series SET next_due=(now() AT TIME ZONE 'America/Chicago')::date WHERE id=$1",
          [sid],
        );
        await tx(pool, generate);
        assert.equal((await schedule()).active, false);
        assert.equal((await schedule()).assignee_id, null);
        assert.deepEqual(
          (await occurrences()).map((c) => c.id),
          generated.map((c) => c.id),
        );
        await pool.query("UPDATE users SET disabled=false WHERE id=$1", [X.id]);
        await x("/series/" + sid, "PATCH", { active: true });
        assert.equal((await schedule()).assignee_id, X.id);
        await x("/chores/" + first.id + "?scope=future", "DELETE");
        assert.equal((await schedule()).active, false);
      },
    );
    await t.test(
      "leave with debt, invalidated invitation, private settlement access and household archive",
      async () => {
        const invite = await b("/invitations", "POST", { hours: 24 }, 201);
        await b("/household/leave", "POST");
        assert.equal((await b("/auth/me")).user.household_id, null);
        await b("/messages", "GET", null, 409);
        await b("/household", "GET", null, 409);
        await b(
          "/ledger?household_id=" + (await outside("/household")).household.id,
          "GET",
          null,
          404,
        );
        const p = await b(
          "/repayments",
          "POST",
          { from_id: B.id, to_id: A.id, household_id: H.id, amount: "1" },
          201,
        );
        await a("/repayments/" + p.id + "/decision", "POST", { accept: true });
        assert.equal(
          (await b("/ledger")).transfers.find((t) => t.to_id === A.id).amount,
          675,
        );
        assert.ok(
          (await b("/invitations")).find((i) => i.id === invite.id).revoked_at,
        );
        const house = await a("/household");
        assert.ok(
          house.series.find((s) => s.id === chore.series_id).active === false,
        );
        assert.ok(
          house.chores
            .filter((x) => x.assignee_id === B.id)
            .every((x) => x.completed_at),
        );
        assert.ok(
          (await a("/notifications")).items.some(
            (n) => n.kind === "member.left",
          ),
        );
        await a("/series/" + chore.series_id, "PATCH", {
          title: "Reassigned schedule",
          assignee_id: A.id,
          next_due: "2027-01-01",
          every_weeks: 2,
        });
        await a("/series/" + chore.series_id, "PATCH", { active: true });
        assert.equal(
          (await a("/household")).series.find((s) => s.id === chore.series_id)
            .assignee_id,
          A.id,
        );
        const before = (await b("/ledger")).events.length;
        await admin("/households/" + H.id, "DELETE", {}, 404); // namespaced endpoint only
        await admin("/admin/households/" + H.id, "DELETE", {
          confirmation: H.name,
          current_password: password,
        });
        assert.equal((await a("/auth/me")).user.household_id, null);
        assert.equal((await b("/ledger")).events.length, before);
        assert.ok((await b("/ledger")).groups[0].archived_at);
      },
    );
    await t.test(
      "administrator voids preserve ledger and closing users anonymizes without destroying history",
      async () => {
        const before = (await admin("/admin/finance?household_id=" + H.id))
          .events.length;
        await admin("/admin/finance/expenses/" + expense.id + "/void", "POST", {
          reason: "Duplicate",
          current_password: password,
        });
        await admin(
          "/admin/finance/expenses/" + expense.id + "/void",
          "POST",
          { reason: "Again", current_password: password },
          409,
        );
        let l = await admin("/admin/finance?household_id=" + H.id);
        assert.equal(l.events.length, before + 1);
        assert.ok(
          l.transfers.some((p) => p.from_id === A.id && p.to_id === B.id),
        );
        await admin(
          "/admin/finance/repayments/" + payment.id + "/void",
          "POST",
          { reason: "Incorrect record", current_password: password },
        );
        await admin("/admin/users/" + C.id, "DELETE", {
          confirmation: C.email,
          current_password: password,
        });
        await c("/auth/me", "GET", null, 401);
        l = await admin("/admin/finance?household_id=" + H.id);
        assert.ok(l.members.find((m) => m.id === C.id).deleted);
        assert.ok(l.expenses.length >= 3);
        assert.ok(l.repayments.length >= 3);
        const audit = await admin("/admin/audit");
        assert.ok(audit.items.some((x) => x.action === "finance.void"));
        assert.ok(audit.items.some((x) => x.action === "user.delete"));
      },
    );
    await t.test(
      "manual creation bypasses closed signup, forces new password, admin credentials and role protections",
      async () => {
        await admin("/admin/settings", "PATCH", {
          registration_enabled: false,
          allowed_email_domains: ["uic.edu"],
        });
        const d = client();
        await d(
          "/auth/register",
          "POST",
          {
            name: "Blocked",
            email: `blocked-${suffix}@test.invalid`,
            password,
          },
          403,
        );
        const u = await admin(
          "/admin/users",
          "POST",
          {
            name: "Created manually",
            email: `manual-${suffix}@test.invalid`,
            password,
            current_password: password,
          },
          201,
        );
        await d("/auth/login", "POST", { email: u.email, password });
        assert.equal((await d("/auth/me")).user.must_change_password, true);
        await d("/households", "POST", { name: "No" }, 403);
        await d("/auth/password", "POST", {
          current_password: password,
          password: "changed-password-456",
        });
        await d("/auth/me", "GET", null, 401);
        await d("/auth/login", "POST", {
          email: u.email,
          password: "changed-password-456",
        });
        assert.equal((await d("/auth/me")).user.must_change_password, false);
        await admin("/admin/users/" + u.id + "/profile", "PATCH", {
          name: "Renamed",
          email: `renamed-${suffix}@test.invalid`,
          current_password: password,
        });
        await d("/auth/me", "GET", null, 401);
        await admin("/admin/users/" + u.id + "/password", "POST", {
          password: "reset-password-789",
          current_password: password,
        });
        await d("/auth/login", "POST", {
          email: `renamed-${suffix}@test.invalid`,
          password: "reset-password-789",
        });
        assert.equal((await d("/auth/me")).user.must_change_password, true);
        await admin(
          "/admin/users/" + ADMIN.id,
          "PATCH",
          { disabled: true },
          400,
        );
        await admin("/admin/settings", "PATCH", {
          registration_enabled: true,
          allowed_email_domains: [],
        });
      },
    );
    await t.test(
      "queued membership mutation cannot revive an account disabled while waiting",
      async () => {
        const stale = client();
        const user = await register(stale, "Queued");
        const lock = await pool.connect();
        try {
          await lock.query("BEGIN");
          await lock.query("SELECT pg_advisory_xact_lock(4092026)");
          const pending = stale(
            "/households",
            "POST",
            { name: "Must never be created" },
            null,
          );
          let waiting = false;
          for (let n = 0; n < 50; n++) {
            const q = await pool.query(
              "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event='advisory'",
            );
            if (q.rowCount) {
              waiting = true;
              break;
            }
            await new Promise((r) => setTimeout(r, 50));
          }
          assert.ok(waiting, "request should wait on lock");
          await lock.query(
            "UPDATE users SET disabled=true,session_version=session_version+1 WHERE id=$1",
            [user.id],
          );
          await lock.query("COMMIT");
          assert.equal((await pending).status, 401);
          assert.equal(
            (
              await pool.query("SELECT household_id FROM users WHERE id=$1", [
                user.id,
              ])
            ).rows[0].household_id,
            null,
          );
        } finally {
          await lock.query("ROLLBACK");
          lock.release();
        }
      },
    );
    await t.test(
      "queued requests cannot commit after logout of that session",
      async () => {
        const stale = client(),
          other = client();
        const account = await register(stale, "SignOut");
        await other("/auth/login", "POST", { email: account.email, password });
        const lock = await pool.connect();
        try {
          await lock.query("BEGIN");
          await lock.query("SELECT pg_advisory_xact_lock(4092026)");
          const pending = stale(
            "/households",
            "POST",
            { name: "Cancelled" },
            null,
          );
          let waiting = false;
          for (let n = 0; n < 60 && !waiting; n++) {
            await new Promise((r) => setTimeout(r, 25));
            waiting = !!(
              await lock.query(
                "SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND objid=4092026",
              )
            ).rowCount;
          }
          assert.ok(waiting);
          await stale("/auth/logout", "POST");
          await lock.query("COMMIT");
          assert.equal((await pending).status, 401);
          assert.equal((await other("/auth/me")).user.household_id, null);
        } finally {
          await lock.query("ROLLBACK");
          lock.release();
        }
      },
    );

    const owner = client(),
      peer = client();
    const P = await register(owner, "ReviewPayer"),
      R = await register(peer, "ReviewPeer");
    const home = await owner(
      "/households",
      "POST",
      { name: "Audit home" },
      201,
    );
    const join = async () => {
      const { code } = await owner("/invitations", "POST", { hours: 1 }, 201);
      await peer("/households/join", "POST", { code });
    };
    await join();
    const expenseBody = {
      household_id: home.id,
      payer_id: P.id,
      title: "Water",
      amount: "12.00",
      split_mode: "equal",
      shares: [{ user_id: R.id }],
    };
    const task = { title: "Task", due_date: "2090-03-01", assignee_id: R.id };
    await t.test(
      "reject stale household writes and malformed input without side effects",
      async () => {
        await owner(
          "/messages",
          "POST",
          { body: "Wrong home", household_id: H.id },
          409,
        );
        await owner("/messages", "POST", { body: "No home" }, 400);
        await owner(
          "/expenses",
          "POST",
          { ...expenseBody, household_id: H.id },
          409,
        );
        await owner("/household/leave", "POST", { household_id: H.id }, 409);
        await owner(
          "/invitations",
          "POST",
          { household_id: H.id, hours: 1 },
          409,
        );
        await owner("/chores", "POST", { ...task, household_id: H.id }, 409);
        for (const path of [
          "/chat/unread?after=1.5",
          "/chat/unread?after=-1",
          "/messages?before=2147483648",
          "/messages?after=2147483648",
          "/notifications?before=1&before=2",
          "/ledger?household_id=1.5",
        ])
          await owner(path, "GET", null, 400);
        await admin("/admin/users/2147483648/impact", "GET", null, 400);
        for (const shares of [[null], [{ user_id: true }], [{}]])
          await owner("/expenses", "POST", { ...expenseBody, shares }, 400);
        assert.equal((await owner("/messages")).items.length, 0);
        assert.equal((await owner("/ledger")).expenses.length, 0);
      },
    );
    await t.test(
      "financial retries deduplicate records, events and notifications but allow deliberate repeats",
      async () => {
        const create = { ...expenseBody, client_id: randomUUID() };
        const [original, retry] = await Promise.all(
          [1, 2].map(() => owner("/expenses", "POST", create, 201)),
        );
        assert.equal(original.id, retry.id);
        await owner(
          "/expenses",
          "POST",
          { ...create, title: "Different" },
          409,
        );
        await owner("/expenses", "POST", { ...create, client_id: "bad" }, 400);
        await peer("/expenses/" + original.id + "/decision", "POST", {
          accept: true,
        });
        const pay = {
          household_id: home.id,
          from_id: R.id,
          to_id: P.id,
          amount: "2.00",
          client_id: randomUUID(),
        };
        const [payment, again] = await Promise.all(
          [1, 2].map(() => peer("/repayments", "POST", pay, 201)),
        );
        assert.equal(payment.id, again.id);
        await peer("/repayments", "POST", { ...pay, amount: "1" }, 409);
        const state = await owner("/ledger");
        assert.equal(state.expenses.length, 1);
        assert.equal(state.repayments.length, 1);
        assert.equal(state.events.length, 3);
        assert.equal(
          (await owner("/notifications")).items.filter(
            (n) => n.kind === "payment.request",
          ).length,
          1,
        );
        assert.equal(
          (await peer("/notifications")).items.filter(
            (n) => n.kind === "expense.request",
          ).length,
          1,
        );
        const another = await owner(
          "/expenses",
          "POST",
          { ...create, client_id: randomUUID() },
          201,
        );
        assert.notEqual(another.id, original.id);
        await owner("/repayments/" + payment.id + "/decision", "POST", {
          accept: true,
        });
        assert.equal(
          (await peer("/repayments", "POST", pay, 201)).id,
          payment.id,
        );
      },
    );
    await t.test(
      "completion is conditional, stale undo fails and reopening releases a departed member",
      async () => {
        const c = await owner("/chores", "POST", task, 201);
        const path = "/chores/" + c.id;
        const finish = { completed: true, completion_version: 0 };
        const results = await Promise.all(
          [owner, peer].map((who) => who(path, "PATCH", finish, null)),
        );
        assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
        const state = async () =>
          (await owner("/household")).chores.find((x) => x.id === c.id);
        const completed = await state();
        assert.equal(
          completed.completed_by,
          results[0].status === 200 ? P.id : R.id,
        );
        await owner(path, "PATCH", { completed: true }, 409);
        assert.deepEqual(await state(), completed);
        assert.equal(
          (await owner("/notifications")).items.filter(
            (n) => n.kind === "chore.completed",
          ).length,
          1,
        );
        await peer("/household/leave", "POST", { household_id: home.id });
        await owner(path, "PATCH", { completed: false, completion_version: 1 });
        assert.equal((await state()).assignee_id, null);
        await owner(path, "PATCH", { completed: true, completion_version: 2 });
        await owner(
          path,
          "PATCH",
          { completed: false, completion_version: 1 },
          409,
        );
        await join();
      },
    );
    await t.test(
      "unassigned fixed schedules pause and one home's refresh never generates another home's tasks",
      async () => {
        const paused = await owner(
          "/chores",
          "POST",
          { ...task, assignee_id: null, every_days: 1 },
          201,
        );
        assert.equal(
          (await owner("/household")).series.find(
            (s) => s.id === paused.series_id,
          ).active,
          false,
        );
        await owner(
          "/series/" + paused.series_id,
          "PATCH",
          { active: true },
          400,
        );
        const c = await owner(
          "/chores",
          "POST",
          { ...task, every_days: 1 },
          201,
        );
        const lock = await pool.connect();
        try {
          await lock.query("BEGIN");
          await lock.query("SELECT pg_advisory_xact_lock(4092026,$1)", [
            home.id,
          ]);
          await pool.query(
            "UPDATE chore_series SET next_due=(now() AT TIME ZONE 'America/Chicago')::date WHERE id=$1",
            [c.series_id],
          );
          await outside("/household");
          await generateDue(pool);
          assert.equal(
            (
              await pool.query("SELECT id FROM chores WHERE series_id=$1", [
                c.series_id,
              ])
            ).rowCount,
            1,
          );
        } finally {
          await lock.query("ROLLBACK");
          lock.release();
        }
        await Promise.all([
          owner("/household"),
          peer("/household"),
          generateDue(pool),
        ]);
        assert.equal(
          (
            await pool.query("SELECT id FROM chores WHERE series_id=$1", [
              c.series_id,
            ])
          ).rowCount,
          2,
        );
        await admin("/admin/users/" + R.id, "PATCH", { disabled: true });
        const house = await owner("/household");
        assert.equal(
          house.series.find((s) => s.id === c.series_id).active,
          false,
        );
        assert.ok(
          !house.chores.some((c) => !c.completed_at && c.assignee_id === R.id),
        );
        await owner("/chores", "POST", task, 400);
        await owner("/expenses", "POST", expenseBody, 400);
        await admin("/admin/users/" + R.id, "PATCH", { disabled: false });
        await peer("/auth/login", "POST", { email: R.email, password });
      },
    );
    await t.test(
      "closed creditors cannot create a new debt, and admin counts ignore deleted and archived tasks",
      async () => {
        const before = (await admin("/admin/overview")).open_chores;
        const c = await owner("/chores", "POST", task, 201);
        assert.equal((await admin("/admin/overview")).open_chores, before + 1);
        await owner("/chores/" + c.id, "DELETE");
        assert.equal((await admin("/admin/overview")).open_chores, before);
        const pending = (await peer("/ledger")).expenses.find(
          (e) => e.shares[0].status === "pending",
        );
        await admin("/admin/users/" + P.id, "DELETE", {
          current_password: password,
          confirmation: P.email,
        });
        await peer(
          "/expenses/" + pending.id + "/decision",
          "POST",
          { accept: true },
          409,
        );
        const after = await peer("/ledger");
        assert.equal(
          after.expenses.find((e) => e.id === pending.id).shares[0].status,
          "withdrawn",
        );
        assert.equal(after.transfers[0].amount, 1000);
        const open = (await peer("/household")).chores.filter(
          (c) => !c.completed_at,
        ).length;
        await admin("/admin/households/" + home.id, "DELETE", {
          current_password: password,
          confirmation: home.name,
        });
        assert.equal(
          (await admin("/admin/overview")).open_chores,
          before - open,
        );
      },
    );
  } finally {
    await pool.query(
      "UPDATE site_settings SET registration_enabled=true,allowed_email_domains='{}'",
    );
    await pool.end();
  }
});
