import { test, expect } from "@playwright/test";
import pg from "pg";
import AxeBuilder from "@axe-core/playwright";
process.loadEnvFile(".env.test");
if (!new URL(process.env.DATABASE_URL).pathname.endsWith("_test"))
  throw Error("Dedicated test database required");

test("roommates create, generate and edit a daily rotation in English and Chinese", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(15000);
  const headers = { "X-Dwell-Request": "1", "X-Forwarded-For": "192.0.2.181" };
  await page.context().setExtraHTTPHeaders(headers);
  const peers = [];
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const call = async (request, path, data, status = 201) => {
    const response = await request.post("/api" + path, { data });
    expect(response.status(), await response.text()).toBe(status);
    return response.json();
  };
  const register = (request, name) =>
    call(request, "/auth/register", {
      name,
      email: `${name}-${Date.now()}@test.invalid`,
      password: "rotation-browser-password",
    });
  try {
    const { user: alice } = await register(page.request, "RotationAlice");
    await call(page.request, "/households", { name: "Rotation apartment" });
    const users = [alice];
    for (const name of ["RotationBob", "RotationCam"]) {
      const ctx = await browser.newContext({
        baseURL,
        extraHTTPHeaders: headers,
      });
      peers.push(ctx);
      users.push((await register(ctx.request, name)).user);
      const invite = await call(page.request, "/invitations", { hours: 1 });
      await call(ctx.request, "/households/join", { code: invite.code }, 200);
    }
    await page.goto("/");
    await page
      .getByRole("button", { name: "Add a chore", exact: true })
      .first()
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("What needs doing?").fill("Take turns with trash");
    await dialog.getByLabel("Due date", { exact: true }).fill("2096-01-01");
    await dialog.getByLabel("Repeat unit").selectOption("days");
    await dialog.getByLabel("Repeat every (days; 0 = once)").fill("1");
    await dialog.getByLabel("Assignment mode").selectOption("rotation");
    await expect(dialog).toContainText(
      "RotationAlice → RotationBob → RotationCam",
    );
    await dialog
      .getByRole("button", { name: "Add chore", exact: true })
      .click();
    await expect(dialog).not.toBeVisible();
    const choresTab = () =>
      page
        .getByRole("navigation")
        .getByRole("button", { name: /^Chores/ })
        .click();
    await choresTab();
    const schedule = page
      .locator(".v2-record")
      .filter({ hasText: "Take turns with trash" });
    await expect(schedule).toContainText("Next roommate: RotationBob");
    const home = await (await page.request.get("/api/household")).json();
    const sid = home.series[0].id;
    expect(home.chores[0].assignee_id).toBe(alice.id);
    await db.query(
      "UPDATE chore_series SET next_due=(now() AT TIME ZONE 'America/Chicago')::date-1 WHERE id=$1",
      [sid],
    );
    await page.reload();
    await choresTab();
    await expect(schedule).toContainText("Next roommate: RotationAlice");
    const generated = await (await page.request.get("/api/household")).json();
    expect(
      generated.chores
        .filter((c) => c.id !== home.chores[0].id)
        .sort((a, b) => a.id - b.id)
        .map((c) => c.assignee_id),
    ).toEqual([users[1].id, users[2].id]);
    await page
      .getByRole("button", { name: "Edit Take turns with trash", exact: true })
      .first()
      .click();
    await expect(dialog.getByLabel("Assignment mode")).toHaveValue("rotation");
    await dialog.getByLabel("Due date", { exact: true }).fill("2096-02-01");
    await dialog
      .getByRole("combobox", { name: "Assigned to", exact: true })
      .selectOption(String(users[2].id));
    await dialog.getByLabel("Apply changes to").selectOption("future");
    await dialog
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(dialog).not.toBeVisible();
    await expect(schedule).toContainText("Next roommate: RotationAlice");
    await schedule.getByText("Edit future schedule", { exact: true }).click();
    await schedule.getByLabel("Assignment mode").selectOption("fixed");
    await schedule
      .getByRole("combobox", { name: "Assigned to", exact: true })
      .selectOption(String(users[1].id));
    await schedule
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(schedule).toContainText(
      "Fixed roommate · Next roommate: RotationBob",
    );
    await page.getByRole("button", { name: "中文", exact: true }).click();
    await schedule.getByLabel("分配方式").selectOption("rotation");
    await schedule
      .getByRole("button", { name: "保存修改", exact: true })
      .click();
    await expect(schedule).toContainText(
      "舍友轮流负责 · 下次负责人: RotationBob",
    );
    await page.reload();
    await page
      .getByRole("navigation")
      .getByRole("button", { name: /^家务/ })
      .click();
    await expect(schedule).toContainText(
      "舍友轮流负责 · 下次负责人: RotationBob",
    );
    await schedule.getByText("修改后续安排", { exact: true }).click();
    await expect(schedule.getByLabel("分配方式")).toHaveValue("rotation");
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
    expect(errors).toEqual([]);
  } finally {
    await db.end();
    for (const ctx of peers) await ctx.close().catch(() => {});
  }
});
