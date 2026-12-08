import { test, expect } from "@playwright/test";
import pg from "pg";
import AxeBuilder from "@axe-core/playwright";
process.loadEnvFile(".env.test");
if (!new URL(process.env.DATABASE_URL).pathname.endsWith("_test"))
  throw Error("Management tests require a dedicated test database.");
test("registration controls, credential changes, account closure and household archival preserve integrity", async ({
  page,
  playwright,
}) => {
  test.setTimeout(90000);
  const base = "http://127.0.0.1:3001",
    suffix = Date.now(),
    password = "original-password-123",
    newPassword = "replacement-password-456";
  const headers = { "X-Dwell-Request": "1", "X-Forwarded-For": "192.0.2.123" };
  await page.context().setExtraHTTPHeaders(headers);
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const member = await playwright.request.newContext({
    baseURL: base,
    extraHTTPHeaders: headers,
  });
  const roommate = await playwright.request.newContext({
    baseURL: base,
    extraHTTPHeaders: headers,
  });
  const admin = page.request;
  async function call(client, path, method = "get", data, status = 200) {
    const r = await client[method](base + "/api" + path, { data, headers });
    expect(r.status(), await r.text()).toBe(status);
    return r.json();
  }
  const email = `management-${suffix}@test.invalid`,
    memberEmail = `delete-${suffix}@test.invalid`,
    changedEmail = `changed-${suffix}@outside.invalid`;
  try {
    await db.query(
      "UPDATE site_settings SET registration_enabled=true,allowed_email_domains='{}' WHERE id=1",
    );
    const { user: a } = await call(
      admin,
      "/auth/register",
      "post",
      { name: "Management Admin", email, password },
      201,
    );
    await db.query("UPDATE users SET is_admin=true WHERE id=$1", [a.id]);
    const { user: m } = await call(
      member,
      "/auth/register",
      "post",
      { name: "Deletion target", email: memberEmail, password },
      201,
    );
    const { user: r } = await call(
      roommate,
      "/auth/register",
      "post",
      {
        name: "Remaining roommate",
        email: `remain-${suffix}@test.invalid`,
        password,
      },
      201,
    );
    await call(
      member,
      "/admin/settings",
      "patch",
      { registration_enabled: false, allowed_email_domains: [] },
      403,
    );
    await page.goto("/admin");
    await page
      .getByRole("button", { name: "Registration settings", exact: true })
      .click();
    await page.getByLabel("Allow new users to register").uncheck();
    await page
      .getByRole("button", { name: "Save registration settings" })
      .click();
    await expect(page.locator(".info-box[role=status]")).toContainText(
      "Change saved",
    );
    await call(
      roommate,
      "/auth/register",
      "post",
      { name: "Blocked", email: `paused-${suffix}@test.invalid`, password },
      403,
    );
    const publicPage = await roommate.get(base + "/api/auth/registration");
    expect((await publicPage.json()).registration_enabled).toBe(false);
    const visitor = await page
      .context()
      .browser()
      .newContext({ locale: "en-US", extraHTTPHeaders: headers });
    const signup = await visitor.newPage();
    await signup.goto(base);
    await signup.getByRole("button", { name: "Sign up", exact: true }).click();
    await expect(signup.getByRole("status")).toContainText(
      "New account registration is currently paused.",
    );
    await expect(
      signup.getByRole("button", { name: "Create account", exact: true }),
    ).toBeDisabled();
    await visitor.close();
    await page.getByLabel("Allow new users to register").check();
    await page
      .getByLabel("Allowed email domains", { exact: false })
      .fill("uic.edu\nILLINOIS.EDU");
    await page
      .getByRole("button", { name: "Save registration settings" })
      .click();
    await expect(
      page.getByLabel("Allowed email domains", { exact: false }),
    ).toHaveValue("illinois.edu\nuic.edu");
    await call(
      roommate,
      "/auth/register",
      "post",
      {
        name: "Blocked suffix",
        email: `a-${suffix}@uic.edu.evil.test`,
        password,
      },
      403,
    );
    await call(
      roommate,
      "/auth/register",
      "post",
      { name: "Blocked subdomain", email: `a-${suffix}@sub.uic.edu`, password },
      403,
    );
    // A separate request context keeps the existing roommate session intact.
    const allowed = await playwright.request.newContext({
      baseURL: base,
      extraHTTPHeaders: headers,
    });
    await call(
      allowed,
      "/auth/register",
      "post",
      { name: "Allowed student", email: `student-${suffix}@UIC.EDU`, password },
      201,
    );
    await allowed.dispose();
    await call(
      admin,
      "/admin/settings",
      "patch",
      { registration_enabled: true, allowed_email_domains: ["*.uic.edu"] },
      400,
    );
    await page.getByRole("button", { name: "Users", exact: true }).click();
    await page.getByLabel("Search users").fill(memberEmail);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.locator(".admin-record")).toHaveCount(1);
    await page
      .getByRole("button", { name: "Edit account", exact: true })
      .click();
    await page
      .getByLabel("Display name", { exact: true })
      .fill("Renamed member");
    await page.getByLabel("Login email", { exact: false }).fill(changedEmail);
    await page.getByLabel("Your administrator password").fill("wrong-password");
    await page.getByRole("button", { name: "Confirm change" }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Your administrator password is incorrect.",
    );
    await page.getByLabel("Your administrator password").fill(password);
    await page.getByRole("button", { name: "Confirm change" }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await call(member, "/auth/me", "get", undefined, 401);
    await call(member, "/auth/login", "post", {
      email: changedEmail,
      password,
    });
    await call(
      admin,
      `/admin/users/${m.id}/profile`,
      "patch",
      { name: "Duplicate", email, current_password: password },
      409,
    );
    await page.getByLabel("Search users").fill(changedEmail);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page
      .getByRole("button", { name: "Reset password", exact: true })
      .click();
    await page
      .getByLabel("New login password", { exact: true })
      .fill(newPassword);
    await page.getByLabel("Repeat new password").fill(newPassword);
    await page.getByLabel("Your administrator password").fill(password);
    await page.getByRole("button", { name: "Confirm change" }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await call(member, "/auth/me", "get", undefined, 401);
    await call(
      member,
      "/auth/login",
      "post",
      { email: changedEmail, password },
      401,
    );
    await call(member, "/auth/login", "post", {
      email: changedEmail,
      password: newPassword,
    });
    await page
      .getByRole("button", { name: "Sign out all sessions", exact: true })
      .click();
    await page.getByLabel("Your administrator password").fill(password);
    await page.getByRole("button", { name: "Confirm change" }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await call(member, "/auth/me", "get", undefined, 401);
    await call(member, "/auth/login", "post", {
      email: changedEmail,
      password: newPassword,
    });
    await call(member, "/auth/password", "post", {
      current_password: newPassword,
      password: "final-password-789",
    });
    await call(member, "/auth/login", "post", {
      email: changedEmail,
      password: "final-password-789",
    });
    const h = await call(
      member,
      "/households",
      "post",
      { name: `Management home ${suffix}` },
      201,
    );
    const inv = await call(member, "/invitations", "post", { hours: 24 }, 201);
    await call(roommate, "/households/join", "post", { code: inv.code });
    const chore = await call(
      member,
      "/chores",
      "post",
      {
        title: "Remove with member",
        assignee_id: m.id,
        due_date: "2027-01-01",
      },
      201,
    );
    const shared = await call(
      roommate,
      "/expenses",
      "post",
      {
        household_id: h.id,
        title: "Shared purchase",
        amount: "12",
        payer_id: r.id,
        split_mode: "equal",
        shares: [{ user_id: m.id }, { user_id: r.id }],
      },
      201,
    );
    const kept = await call(
      roommate,
      "/expenses",
      "post",
      {
        household_id: h.id,
        title: "Roommate only",
        amount: "3",
        payer_id: r.id,
        split_mode: "equal",
        shares: [{ user_id: r.id }],
      },
      201,
    );
    await call(member, `/expenses/${shared.id}/decision`, "post", {
      accept: true,
    });
    await call(
      member,
      "/repayments",
      "post",
      { from_id: m.id, to_id: r.id, household_id: h.id, amount: "2" },
      201,
    );
    // Deleting a former administrator must preserve their audit history without a dangling FK.
    await db.query(
      "INSERT INTO admin_audit(actor_id,action,target_type,target_id) VALUES($1,'test.record','user',$1)",
      [m.id],
    );
    await call(
      admin,
      `/admin/users/${a.id}`,
      "delete",
      { confirmation: email, current_password: password },
      400,
    );
    await call(
      admin,
      `/admin/users/${m.id}`,
      "delete",
      { confirmation: "wrong", current_password: password },
      400,
    );
    await page
      .getByRole("button", { name: "Close account", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      "Records preserved in history",
    );
    await expect(
      page.getByRole("button", { name: "Confirm change" }),
    ).toBeDisabled();
    await page.getByLabel(`Type ${changedEmail} to confirm`).fill(changedEmail);
    await page.getByLabel("Your administrator password").fill(password);
    await page.getByRole("button", { name: "Confirm change" }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    expect(
      (
        await db.query(
          "SELECT id FROM users WHERE id=$1 AND deleted_at IS NULL",
          [m.id],
        )
      ).rowCount,
    ).toBe(0);
    await call(member, "/auth/me", "get", undefined, 401);
    const state = await call(roommate, "/household");
    expect(state.chores.find((c) => c.id === chore.id).assignee_id).toBe(null);
    expect(state.expenses.map((e) => e.id)).toEqual([kept.id, shared.id]);
    expect(state.repayments).toHaveLength(1);
    expect(state.balances.find((b) => b.id === r.id).balance).toBe(600);
    expect(
      (
        await db.query("SELECT * FROM expense_shares WHERE expense_id=$1", [
          shared.id,
        ])
      ).rowCount,
    ).toBe(2);
    expect(
      (
        await db.query(
          "SELECT actor_id FROM admin_audit WHERE action='test.record' AND target_id=$1",
          [m.id],
        )
      ).rows[0].actor_id,
    ).toBe(m.id);
    await page.getByRole("button", { name: "Households", exact: true }).click();
    await page.getByLabel("Search households").fill(h.name);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page
      .getByRole("button", { name: "Dissolve household", exact: true })
      .click();
    await page.getByLabel(`Type ${h.name} to confirm`).fill(h.name);
    await page.getByLabel("Your administrator password").fill(password);
    await page.getByRole("button", { name: "Confirm change" }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    expect((await call(roommate, "/auth/me")).user.household_id).toBe(null);
    await call(roommate, "/household", "get", undefined, 409);
    expect(
      (
        await db.query(
          "SELECT id FROM households WHERE id=$1 AND archived_at IS NULL",
          [h.id],
        )
      ).rowCount,
    ).toBe(0);
    const audit = await call(admin, "/admin/audit");
    const serialized = JSON.stringify(audit);
    expect(serialized).not.toContain(newPassword);
    expect(serialized).not.toContain(password);
    expect(audit.items.some((x) => x.action === "household.dissolve")).toBe(
      true,
    );
    await page
      .getByRole("button", { name: "Registration settings", exact: true })
      .click();
    await page.getByRole("button", { name: "中文", exact: true }).click();
    await expect(page.getByRole("heading", { name: "注册管理" })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const scan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(scan.violations.map((v) => v.id)).toEqual([]);
    await page.screenshot({
      path: "test-results/registration-settings-mobile.png",
      fullPage: true,
    });
  } finally {
    await db.query(
      "UPDATE site_settings SET registration_enabled=true,allowed_email_domains='{}' WHERE id=1",
    );
    await db.end();
    await member.dispose();
    await roommate.dispose();
  }
});
