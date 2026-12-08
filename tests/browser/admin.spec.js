import { test, expect } from "@playwright/test";
import pg from "pg";
import AxeBuilder from "@axe-core/playwright";
process.loadEnvFile(".env.test");
if (!new URL(process.env.DATABASE_URL).pathname.endsWith("_test"))
  throw Error("Admin tests require a dedicated test database.");
test("admin permissions, account session revocation, household controls and audit UI", async ({
  page,
  playwright,
}) => {
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const base = "http://127.0.0.1:3001";
  const headers = { "X-Dwell-Request": "1", "X-Forwarded-For": "192.0.2.125" };
  await page.context().setExtraHTTPHeaders(headers);
  const suffix = Date.now();
  const member = await playwright.request.newContext({
    baseURL: base,
    extraHTTPHeaders: headers,
  });
  const admin = page.request;
  try {
    let r = await admin.post(base + "/api/auth/register", {
      headers,
      data: {
        name: "Test Administrator",
        email: `admin-${suffix}@test.invalid`,
        password: "admin-test-password",
        is_admin: true,
      },
    });
    expect(r.status()).toBe(201);
    const { user: a } = await r.json();
    expect(a.is_admin).toBe(false);
    expect((await admin.get(base + "/api/admin/overview")).status()).toBe(403);
    await db.query("UPDATE users SET is_admin=true WHERE id=$1", [a.id]);
    r = await member.post("/api/auth/register", {
      data: {
        name: `Member ${suffix}`,
        email: `member-${suffix}@test.invalid`,
        password: "member-test-password",
      },
    });
    const { user: m } = await r.json();
    const h = await (
      await member.post("/api/households", {
        data: { name: `Test home ${suffix}` },
      })
    ).json();
    for (const path of ["/overview", "/users", "/households", "/audit"])
      expect((await member.get("/api/admin" + path)).status()).toBe(403);
    expect(
      (
        await member.patch("/api/admin/users/" + m.id, {
          data: { is_admin: true },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await admin.patch(base + "/api/admin/users/" + a.id, {
          headers,
          data: { disabled: true },
        })
      ).status(),
    ).toBe(400);
    expect(
      (
        await admin.patch(base + "/api/admin/users/" + a.id, {
          headers,
          data: { is_admin: false },
        })
      ).status(),
    ).toBe(400);
    await page.goto("/admin");
    await expect(
      page.getByRole("heading", { name: "Admin panel", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".admin-record").first()).toBeVisible();
    await page.getByRole("button", { name: "Users", exact: true }).click();
    await expect(page.locator(".admin-record").first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Refresh", exact: true }),
    ).toBeEnabled();
    await page.getByLabel("Search users").fill(`member-${suffix}@test.invalid`);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.locator(".admin-record")).toHaveCount(1);
    await page
      .getByRole("button", { name: "Disable account", exact: true })
      .click();
    await page.getByRole("button", { name: "Confirm change" }).click();
    await expect(
      page.getByRole("button", { name: "Enable account" }),
    ).toBeVisible();
    expect((await member.get("/api/auth/me")).status()).toBe(401);
    expect(
      (
        await member.post("/api/auth/login", {
          data: {
            email: `member-${suffix}@test.invalid`,
            password: "member-test-password",
          },
        })
      ).status(),
    ).toBe(403);
    await page.getByRole("button", { name: "Enable account" }).click();
    await page.getByRole("button", { name: "Confirm change" }).click();
    await expect(
      page.getByRole("button", { name: "Disable account", exact: true }),
    ).toBeVisible();
    expect(
      (
        await member.post("/api/auth/login", {
          data: {
            email: `member-${suffix}@test.invalid`,
            password: "member-test-password",
          },
        })
      ).status(),
    ).toBe(200);
    await page.getByRole("button", { name: "Make admin" }).click();
    await page.getByRole("button", { name: "Confirm change" }).click();
    await expect(
      page.getByRole("button", { name: "Remove admin" }),
    ).toBeVisible();
    expect((await member.get("/api/admin/overview")).status()).toBe(200);
    await page.getByRole("button", { name: "Remove admin" }).click();
    await page.getByRole("button", { name: "Confirm change" }).click();
    await expect(
      page.getByRole("button", { name: "Make admin" }),
    ).toBeVisible();
    expect((await member.get("/api/admin/overview")).status()).toBe(403);
    await page.getByRole("button", { name: "Households", exact: true }).click();
    await page.getByLabel("Search households").fill(`Test home ${suffix}`);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.locator(".admin-record")).toHaveCount(1);
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    await page.getByLabel("Household name").fill(`Updated home ${suffix}`);
    await page.getByRole("button", { name: "Confirm change" }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await page.getByLabel("Search households").fill(`Updated home ${suffix}`);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: `Updated home ${suffix}` }),
    ).toBeVisible();
    const inv = await (
      await member.post("/api/invitations", { data: { hours: 24 } })
    ).json();
    await page.getByRole("button", { name: "Revoke invitations" }).click();
    await page.getByRole("button", { name: "Confirm change" }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    const after = await (await member.get("/api/household")).json();
    expect(
      (await (await member.get("/api/invitations")).json()).find(
        (i) => i.id === inv.id,
      ).revoked_at,
    ).toBeTruthy();
    expect(after.household.name).toBe(`Updated home ${suffix}`);
    await page.getByRole("button", { name: "Audit log" }).click();
    await expect(
      page.getByText("Unused invitations revoked", { exact: true }).first(),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const scan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      scan.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target),
      })),
    ).toEqual([]);
    await page.screenshot({
      path: "test-results/admin-mobile.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({
      path: "test-results/admin-desktop.png",
      fullPage: true,
    });
    const log = await (await admin.get(base + "/api/admin/audit")).json();
    expect(
      log.items.some(
        (x) =>
          x.actor_id === a.id &&
          x.action === "user.disable" &&
          x.target_id === m.id,
      ),
    ).toBe(true);
  } finally {
    await member.dispose();
    await db.end();
  }
});
