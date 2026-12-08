import { test, expect } from "@playwright/test";

test("daily and weekly schedules can be created and edited in both languages", async ({
  page,
}) => {
  await page.context().setExtraHTTPHeaders({
    "X-Dwell-Request": "1",
    "X-Forwarded-For": "192.0.2.180",
  });
  const registration = await page.request.post("/api/auth/register", {
    data: {
      name: "Daily chores",
      email: `daily-${Date.now()}@test.invalid`,
      password: "daily-chores-password",
    },
  });
  expect(registration.status()).toBe(201);
  expect(
    (
      await page.request.post("/api/households", {
        data: { name: "Daily chores home" },
      })
    ).status(),
  ).toBe(201);
  await page.goto("/");
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await page
    .getByRole("button", { name: "Add a chore", exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("What needs doing?").fill("Water the plants");
  await dialog.getByLabel("Due date", { exact: true }).fill("2096-02-28");
  await dialog.getByLabel("Repeat unit").selectOption("days");
  await dialog.getByLabel("Repeat every (days; 0 = once)").fill("2");
  await dialog.getByRole("button", { name: "Add chore", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: /^Chores/ })
    .click();
  const schedule = page
    .locator(".v2-record")
    .filter({ hasText: "Water the plants" });
  await expect(schedule).toContainText("Every 2 days");
  await expect(schedule).toContainText("2096-03-01");
  await page
    .getByRole("button", { name: "Edit Water the plants", exact: true })
    .click();
  await expect(dialog.getByLabel("Repeat unit")).toHaveValue("days");
  await expect(dialog.getByLabel("Repeat every (days)")).toHaveValue("2");
  await dialog.getByLabel("Repeat every (days)").fill("1");
  await dialog.getByLabel("Apply changes to").selectOption("future");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(schedule).toContainText("Every day · Next due:");
  await expect(schedule).toContainText("2096-02-29");
  await page.getByRole("button", { name: "中文", exact: true }).click();
  await expect(schedule).toContainText("每 1 天 · 下次日期:");
  await page.getByRole("button", { name: "English", exact: true }).click();
  await schedule.getByText("Edit future schedule", { exact: true }).click();
  await schedule.getByLabel("Repeat unit").selectOption("weeks");
  await schedule.getByLabel("Repeat every (weeks)").fill("3");
  await schedule
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(schedule).toContainText("Every 3 weeks");
  await page.reload();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: /^Chores/ })
    .click();
  await expect(schedule).toContainText("Every 3 weeks");
  await schedule.getByText("Edit future schedule", { exact: true }).click();
  await expect(schedule.getByLabel("Repeat unit")).toHaveValue("weeks");
  await schedule.getByLabel("Repeat every (weeks)").fill("1");
  await schedule
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(schedule).toContainText("Every week · Next due:");
  await page.getByRole("button", { name: "中文", exact: true }).click();
  await expect(schedule).toContainText("每 1 周 · 下次日期:");
  await schedule.getByLabel("重复单位").selectOption("days");
  await schedule.getByLabel("重复间隔（天）", { exact: true }).fill("4");
  await schedule.getByRole("button", { name: "保存修改", exact: true }).click();
  await expect(schedule).toContainText("每 4 天");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
