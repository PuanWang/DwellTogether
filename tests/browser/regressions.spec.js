import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

const headers = { "X-Dwell-Request": "1", "X-Forwarded-For": "192.0.2.195" };
async function post(request, path, data) {
  const response = await request.post("/api" + path, { headers, data });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}
async function account(request, name) {
  return (
    await post(request, "/auth/register", {
      name,
      email: randomUUID() + "@test.invalid",
      password: "browser-regression-password",
    })
  ).user;
}
const button = (page, name) => page.getByRole("button", { name, exact: true });
async function join(request, peer) {
  const { code } = await post(request, "/invitations", { hours: 1 });
  await post(peer, "/households/join", { code });
}

test("a stale chat window cannot deliver a draft to another household", async ({
  page,
  request,
}) => {
  await page.context().setExtraHTTPHeaders(headers);
  await account(page.request, "Writer");
  const original = await post(page.request, "/households", {
    name: "First home",
  });
  await account(request, "Other");
  await post(request, "/households", { name: "Second home" });
  await page.goto("/");
  await button(page, "Chat").first().click();
  await expect(page.getByText("Live updates", { exact: true })).toBeVisible();
  const draft = page.getByLabel("Message", { exact: true });
  await draft.fill("Private to first home");
  await post(page.request, "/household/leave", { household_id: original.id });
  await join(request, page.request);
  await expect(page.locator(".topbar-location")).toContainText("First home");
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/api/messages") && r.request().method() === "POST",
  );
  await button(page, "Send").click();
  expect((await response).status()).toBe(409);
  await expect(draft).toHaveValue("Private to first home");
  expect((await (await request.get("/api/messages")).json()).items).toEqual([]);
  await page.reload();
  await button(page, "Chat").first().click();
  await expect(draft).toHaveValue("");
});

test("an old ledger cannot create expenses or overwrite a newly selected ledger", async ({
  page,
  request,
}) => {
  await page.context().setExtraHTTPHeaders(headers);
  const user = await account(page.request, "Ledger owner");
  const old = await post(page.request, "/households", {
    name: "Old household",
  });
  const charge = (household_id, user_id, title) =>
    post(page.request, "/expenses", {
      household_id,
      user_id,
      title,
      amount: "4",
      split_mode: "equal",
      payer_id: user.id,
      shares: [{ user_id }],
    });
  await charge(old.id, user.id, "Historical expense");
  await post(page.request, "/household/leave", { household_id: old.id });
  const current = await post(page.request, "/households", {
    name: "Current household",
  });
  const peer = await account(request, "Peer");
  await join(page.request, request);
  await charge(current.id, peer.id, "Current expense");
  await page.goto("/");
  await button(page, "Ledger").first().click();
  await expect(
    page.getByText("Current expense", { exact: true }),
  ).toBeVisible();
  const picker = page.locator(".ledger-panel select").first();
  let release, ready, finish;
  const hold = new Promise((resolve) => (release = resolve));
  const pending = new Promise((resolve) => (ready = resolve));
  const settled = new Promise((resolve) => (finish = resolve));
  await page.route(
    "**/api/ledger?household_id=" + current.id,
    async (route) => {
      const response = await route.fetch();
      ready();
      await hold;
      // Switching households can already have aborted the original request.
      await route.fulfill({ response }).catch(() => {});
      finish();
    },
    { times: 1 },
  );
  await button(page, "Withdraw pending shares").click();
  await pending;
  try {
    await picker.selectOption(String(old.id));
    await expect(
      page.getByText("Historical expense", { exact: true }),
    ).toBeVisible();
    await expect(button(page, "Add expense")).toHaveCount(0);
  } finally {
    release();
  }
  await settled;
  // The prior response must never replace the visible records.
  await expect(page.locator(".expense-request h4")).toHaveText([
    "Historical expense",
  ]);
  await expect(picker).toHaveValue(String(old.id));
  await picker.selectOption(String(current.id));
  await expect(button(page, "Add expense")).toBeVisible();
  await expect(page.locator(".expense-request h4")).toHaveText([
    "Current expense",
  ]);
});

test("losing a financial POST response or a subsequent refresh does not duplicate the submission", async ({
  page,
  request,
}) => {
  await page.context().setExtraHTTPHeaders(headers);
  const payer = await account(request, "Creditor");
  const home = await post(request, "/households", { name: "Retry household" });
  const peer = await account(page.request, "Participant");
  await join(request, page.request);
  const ledger = async () => (await page.request.get("/api/ledger")).json();
  const loseResponse = async (path) =>
    page.route(
      "**/api/" + path,
      async (route) => {
        const result = await route.fetch();
        expect(result.status()).toBe(201);
        await route.abort("failed");
      },
      { times: 1 },
    );
  await page.goto("/");
  const expense = async (title) => {
    await button(page, "Record expense").click();
    await page.getByLabel("What was it for?").fill(title);
    await page.getByLabel("Total amount (USD)").fill("12");
  };
  await expense("Retry cost");
  await loseResponse("expenses");
  await button(page, "Save expense").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await button(page, "Save expense").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await ledger()).expenses).toHaveLength(1);
  await expense("Refresh cost");
  await page.route(
    "**/api/household?*",
    (route) => route.fulfill({ status: 503, json: { error: "Offline" } }),
    { times: 1 },
  );
  await button(page, "Save expense").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Saved.");
  expect((await ledger()).expenses).toHaveLength(2);
  const debt = await post(request, "/expenses", {
    household_id: home.id,
    payer_id: payer.id,
    title: "Shared cost",
    amount: "10",
    split_mode: "equal",
    shares: [{ user_id: peer.id }],
  });
  await post(page.request, "/expenses/" + debt.id + "/decision", {
    accept: true,
  });
  await button(page, "Ledger").first().click();
  await page.getByLabel("Amount (USD)").fill("2");
  await loseResponse("repayments");
  await button(page, "Submit payment").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await button(page, "Submit payment").click();
  await expect(page.getByLabel("Amount (USD)")).toHaveValue("8.00");
  expect((await ledger()).repayments).toHaveLength(1);
  await page.getByLabel("Amount (USD)").fill("1");
  await page.route(
    "**/api/ledger?*",
    (route) => route.fulfill({ status: 503, json: { error: "Offline" } }),
    { times: 1 },
  );
  await button(page, "Submit payment").click();
  await expect(
    page.getByText("Payment recorded. Waiting for the ledger to refresh."),
  ).toBeVisible();
  await expect(button(page, "Submit payment")).toHaveCount(0);
  expect((await ledger()).repayments).toHaveLength(2);
});

test.describe("household calendar", () => {
  test.use({ timezoneId: "Asia/Shanghai" });
  test("today, due badges and the default form date follow Chicago", async ({
    page,
  }) => {
    await page.context().setExtraHTTPHeaders(headers);
    const user = await account(page.request, "Traveler");
    const home = await post(page.request, "/households", {
      name: "Chicago home",
    });
    await post(page.request, "/chores", {
      title: "Evening chore",
      assignee_id: user.id,
      due_date: "2026-12-08",
      household_id: home.id,
    });
    await page.clock.setFixedTime(new Date("2026-12-08T18:00:00Z"));
    await page.goto("/");
    await expect(page.locator(".today-heading .eyebrow")).toContainText(
      "December 8",
    );
    await expect(page.locator(".chore-row .badge")).toHaveText("Today");
    await button(page, "Add a chore").first().click();
    await expect(page.getByLabel("Due date", { exact: true })).toHaveValue(
      "2026-12-08",
    );
    await page.keyboard.press("Escape");
    await page.clock.setFixedTime(new Date("2026-12-09T06:01:00Z"));
    await page
      .getByRole("button", { name: /^Chores/ })
      .first()
      .click();
    await expect(page.locator(".chore-row .badge")).toHaveText("Overdue");
  });
});
