import { test, expect } from "@playwright/test";
import pg from "pg";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
process.loadEnvFile(".env.test");
if (!new URL(process.env.DATABASE_URL).pathname.endsWith("_test"))
  throw Error("Dedicated test database required");

test("live chat shares a stream, stays idle, recovers offline and retries without duplicates", async ({
  browser,
}) => {
  test.setTimeout(90000);
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const suffix = randomUUID(),
    users = [],
    contexts = [];
  let home;
  try {
    home = (
      await db.query("INSERT INTO households(name) VALUES($1) RETURNING id", [
        "Realtime " + suffix,
      ])
    ).rows[0].id;
    const hash = await bcrypt.hash("live-chat-password", 4);
    for (let i = 0; i < 2; i++) {
      const user = (
        await db.query(
          "INSERT INTO users(name,email,password_hash,household_id) VALUES($1,$2,$3,$4) RETURNING *",
          ["Realtime " + i, `live-${suffix}-${i}@test.invalid`, hash, home],
        )
      ).rows[0];
      users.push(user);
      const context = await browser.newContext({
        locale: "en-US",
        extraHTTPHeaders: {
          "X-Dwell-Request": "1",
          "X-Forwarded-For": `192.0.2.${220 + i}`,
        },
      });
      contexts.push(context);
      const login = await context.request.post("/api/auth/login", {
        data: { email: user.email, password: "live-chat-password" },
      });
      expect(login.status()).toBe(200);
    }
    const a = await contexts[0].newPage(),
      b = await contexts[1].newPage();
    const errors = [],
      requests = [];
    for (const page of [a, b])
      page.on("pageerror", (e) => errors.push(e.message));
    b.on("request", (r) => {
      if (/\/api\/(messages|chat\/)/.test(r.url())) requests.push(r);
    });
    for (const page of [a, b]) {
      await page.goto("/");
      await page.getByRole("button", { name: /Chat/ }).first().click();
      await expect(
        page.getByText("Live updates", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText("Make yourself heard.")).toBeVisible();
    }
    expect(
      requests.filter((r) => new URL(r.url()).pathname === "/api/chat/events"),
    ).toHaveLength(1);
    await b.waitForTimeout(500); // Let initial ready/read reconciliation settle.
    const idleCount = requests.length;
    await b.waitForTimeout(6000); // Longer than the previous five-second polling interval.
    expect(requests.length).toBe(idleCount);
    await a.getByLabel("Message", { exact: true }).fill("Instant hello");
    await a.getByRole("button", { name: "Send", exact: true }).click();
    await expect(b.locator(".chat-feed")).toContainText("Instant hello", {
      timeout: 3000,
    });
    expect(requests.some((r) => r.url().includes("after="))).toBe(true);

    // The server commits, but the sender loses the POST response. Retry the draft.
    let dropped = false;
    await a.route("**/api/messages", async (route) => {
      if (route.request().method() === "POST" && !dropped) {
        dropped = true;
        await route.fetch();
        await route.abort("failed");
      } else await route.continue();
    });
    await a.getByLabel("Message", { exact: true }).fill("Retry safely");
    await a.getByRole("button", { name: "Send", exact: true }).click();
    await expect(a.getByLabel("Message", { exact: true })).toBeEnabled();
    await expect(a.getByLabel("Message", { exact: true })).toHaveValue(
      "Retry safely",
    );
    await a.getByRole("button", { name: "Send", exact: true }).click();
    await expect(a.getByLabel("Message", { exact: true })).toHaveValue("");
    await expect(
      b.locator(".message-body", { hasText: "Retry safely" }),
    ).toHaveCount(1);
    expect(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM messages WHERE household_id=$1 AND body='Retry safely'",
          [home],
        )
      ).rows[0].n,
    ).toBe(1);

    await contexts[1].setOffline(true);
    await expect(
      b.getByText("Connecting… Messages will sync automatically."),
    ).toBeVisible();
    await a
      .getByLabel("Message", { exact: true })
      .fill("While you were offline");
    await a.getByRole("button", { name: "Send", exact: true }).click();
    await expect(a.getByLabel("Message", { exact: true })).toHaveValue("");
    await db.query(
      "UPDATE messages SET hidden_at=now() WHERE household_id=$1 AND body='Instant hello'",
      [home],
    );
    let unavailable = false;
    await b.route("**/api/chat/events?*", async (route) => {
      if (!unavailable) {
        unavailable = true;
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: '{"error":"temporarily unavailable"}',
        });
      } else await route.continue();
    });
    await contexts[1].setOffline(false);
    await expect(b.getByText("Live updates", { exact: true })).toBeVisible({
      timeout: 10000,
    });
    expect(unavailable).toBe(true);
    await expect(b.locator(".chat-feed")).toContainText(
      "While you were offline",
    );
    await expect(b.locator(".chat-feed")).not.toContainText("Instant hello");
    await expect(b.locator(".chat-feed")).toContainText(
      "This message was hidden by an administrator.",
    );
    await db.query(
      "UPDATE messages SET hidden_at=now() WHERE household_id=$1 AND body='Retry safely'",
      [home],
    );
    await expect(b.locator(".chat-feed")).not.toContainText("Retry safely", {
      timeout: 3000,
    });

    await db.query(
      "INSERT INTO messages(household_id,author_id,body) SELECT $1,$2,'Older record '||n FROM generate_series(1,65) n",
      [home, users[0].id],
    );
    await expect(
      b.getByRole("button", { name: "Older", exact: true }),
    ).toBeVisible();
    await b.getByRole("button", { name: "Older", exact: true }).click();
    await expect(b.locator(".message-body").first()).toHaveText(
      "While you were offline",
    );
    await expect(b.locator(".message-body").last()).toHaveText(
      "Older record 15",
    );
    await expect(b.getByText("Older record 1", { exact: true })).toBeVisible();
    await a.getByLabel("Message", { exact: true }).fill("Stay on history");
    await a.getByRole("button", { name: "Send", exact: true }).click();
    await expect(
      b.getByRole("button", { name: "New messages · Back to latest" }),
    ).toBeVisible();
    await expect(b.locator(".chat-feed")).not.toContainText("Stay on history");
    await b
      .getByRole("button", { name: "New messages · Back to latest" })
      .click();
    await expect(b.locator(".chat-feed")).toContainText("Stay on history");
    // Navigating away keeps the shared connection and updates the unread badge.
    await b.getByRole("button", { name: "Today", exact: true }).click();
    await a.getByLabel("Message", { exact: true }).fill("Unread badge");
    await a.getByRole("button", { name: "Send", exact: true }).click();
    await expect(b.getByRole("button", { name: /Chat/ }).first()).toContainText(
      "1",
    );
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
    if (home) {
      await db.query("DELETE FROM messages WHERE household_id=$1", [home]);
      await db.query(
        "DELETE FROM session WHERE sess->>'userId'=ANY($1::text[])",
        [users.map((u) => String(u.id))],
      );
      await db.query("DELETE FROM users WHERE household_id=$1", [home]);
      await db.query("DELETE FROM households WHERE id=$1", [home]);
    }
    await db.end();
  }
});
