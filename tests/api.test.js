import { test } from "node:test";
import assert from "node:assert/strict";
const base = process.env.TEST_URL || "http://127.0.0.1:3001";
function client() {
  let cookie = "";
  return async (path, method = "GET", body, expected = 200, headers = {}) => {
    const r = await fetch(base + "/api" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Dwell-Request": "1",
        cookie,
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.headers.get("set-cookie"))
      cookie = r.headers.get("set-cookie").split(";")[0];
    const text = await r.text();
    assert.equal(r.status, expected, `${method} ${path}: ${text}`);
    return JSON.parse(text);
  };
}
test("real database multi-user household workflows, authorization, exact balances and repayments", async () => {
  const a = client(),
    b = client(),
    c = client();
  const suffix = Date.now();
  await a("/auth/me", "GET", null, 401);
  const { user: alice } = await a(
    "/auth/register",
    "POST",
    {
      name: "Alice Test",
      email: `alice${suffix}@test.invalid`,
      password: "a-test-password-123",
    },
    201,
  );
  await a("/auth/me", "GET");
  const h = await a("/households", "POST", { name: "API test household" }, 201);
  const { user: bob } = await b(
    "/auth/register",
    "POST",
    {
      name: "Bob Test",
      email: `bob${suffix}@test.invalid`,
      password: "a-test-password-123",
    },
    201,
  );
  await b("/households/join", "POST", { code: "NOT-A-CODE" }, 404);
  await b("/households/join", "POST", { code: h.invite_code });
  const { user: eve } = await c(
    "/auth/register",
    "POST",
    {
      name: "Eve Test",
      email: `eve${suffix}@test.invalid`,
      password: "a-test-password-123",
    },
    201,
  );
  await c("/households", "POST", { name: "Other household" }, 201);
  const chore = await a(
    "/chores",
    "POST",
    {
      title: "Buy soap",
      assignee_id: bob.id,
      due_date: "2026-11-01",
      notes: "Unscented",
    },
    201,
  );
  await c("/chores/" + chore.id, "PATCH", { completed: true }, 404);
  await a(
    "/chores",
    "POST",
    { title: "Bad assignment", assignee_id: eve.id, due_date: "2026-11-01" },
    400,
  );
  await a(
    "/chores",
    "POST",
    { title: "Bad date", assignee_id: alice.id, due_date: "2026-02-30" },
    400,
  );
  await b("/chores/" + chore.id, "PATCH", { completed: true });
  let d = await a("/household");
  assert.ok(d.chores[0].completed_at);
  assert.equal(d.chores[0].completed_by, bob.id);
  await b("/chores/" + chore.id, "PATCH", { completed: false });
  const expense = await a(
    "/expenses",
    "POST",
    {
      title: "Soap",
      amount: "10.01",
      payer_id: alice.id,
      split_mode: "equal",
      shares: [{ user_id: alice.id }, { user_id: bob.id }],
    },
    201,
  );
  assert.deepEqual(
    expense.shares.map((s) => s.amount),
    [501, 500],
  );
  d = await b("/household");
  assert.equal(d.balances.find((x) => x.id === alice.id).balance, 500);
  assert.equal(d.balances.find((x) => x.id === bob.id).balance, -500);
  assert.equal((await c("/household")).expenses.length, 0);
  await c("/expenses/" + expense.id, "DELETE", null, 404);
  await b("/expenses/" + expense.id, "DELETE", null, 404);
  await a(
    "/expenses",
    "POST",
    {
      title: "Invalid share",
      amount: "5.00",
      payer_id: alice.id,
      split_mode: "custom",
      shares: [{ user_id: alice.id, amount: "4.99" }],
    },
    400,
  );
  await a(
    "/expenses",
    "POST",
    {
      title: "Cross household share",
      amount: "5",
      payer_id: alice.id,
      split_mode: "equal",
      shares: [{ user_id: eve.id }],
    },
    400,
  );
  const custom = await b(
    "/expenses",
    "POST",
    {
      title: "Custom purchase",
      amount: "7.00",
      payer_id: bob.id,
      split_mode: "custom",
      shares: [
        { user_id: alice.id, amount: "2.00" },
        { user_id: bob.id, amount: "5.00" },
      ],
    },
    201,
  );
  d = await a("/household");
  assert.equal(d.balances.find((x) => x.id === alice.id).balance, 300);
  assert.equal(d.balances.find((x) => x.id === bob.id).balance, -300);
  const repayment = await b(
    "/repayments",
    "POST",
    { from_id: bob.id, to_id: alice.id, amount: "3.00" },
    201,
  );
  d = await a("/household");
  assert.ok(d.balances.every((x) => x.balance === 0));
  assert.equal(d.transfers.length, 0);
  await a(
    "/repayments",
    "POST",
    { from_id: alice.id, to_id: alice.id, amount: "1" },
    400,
  );
  await c("/repayments/" + repayment.id, "DELETE", null, 404);
  await b("/repayments/" + repayment.id, "DELETE");
  await b("/expenses/" + custom.id, "DELETE");
  await a("/expenses/" + expense.id, "DELETE");
  await a("/chores/" + chore.id, "DELETE");
  d = await b("/household");
  assert.ok(d.balances.every((x) => x.balance === 0));
  assert.equal(d.chores.length, 0);
  await a("/chores", "POST", {}, 403, { origin: "https://evil.invalid" });
  await a("/chores", "POST", {}, 403, { "X-Dwell-Request": "" });
  await a("/auth/logout", "POST");
  await a("/household", "GET", null, 401);
  await a(
    "/auth/login",
    "POST",
    { email: `alice${suffix}@test.invalid`, password: "wrong" },
    401,
  );
  await a("/auth/login", "POST", {
    email: `alice${suffix}@test.invalid`,
    password: "a-test-password-123",
  });
  await a("/household");
});
