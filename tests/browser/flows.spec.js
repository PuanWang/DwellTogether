import { test, expect } from "@playwright/test";
const password = "test-password-123";
async function register(page, name, email) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up", exact: true }).click();
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: false }).fill(password);
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Find your shared space." }),
  ).toBeVisible();
}
test("roommates complete the household, chore, expense and repayment flows on desktop and mobile", async ({
  browser,
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  test.setTimeout(90000);
  await page
    .context()
    .setExtraHTTPHeaders({ "X-Forwarded-For": "192.0.2.126" });
  const suffix = Date.now();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await register(page, "Alex Chen", `alex-ui${suffix}@test.invalid`);
  await page.getByLabel("Household name").fill("SSR · Apartment 402");
  await page.getByRole("button", { name: "Create our home" }).click();
  await expect(page.getByRole("heading", { name: "Hey, Alex" })).toBeVisible();
  await page.getByRole("button", { name: "Household", exact: true }).click();
  await page
    .getByRole("button", { name: "Generate invitation", exact: true })
    .click();
  const code = await page.locator(".invite-token").first().textContent();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    extraHTTPHeaders: { "X-Forwarded-For": "192.0.2.127" },
  });
  const roommate = await context.newPage();
  roommate.on("pageerror", (e) => errors.push(e.message));
  await register(roommate, "Sam Rivera", `sam-ui${suffix}@test.invalid`);
  await roommate
    .getByRole("button", { name: "Join a household", exact: true })
    .click();
  await roommate.getByLabel("Invitation code").fill(code);
  await roommate.getByRole("button", { name: "Join our home" }).click();
  await expect(
    roommate.getByRole("heading", { name: "Hey, Sam" }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await page
    .getByRole("button", { name: "Add a chore", exact: true })
    .first()
    .click();
  await page.getByLabel("What needs doing?").fill("Buy hand soap");
  await page.getByLabel("Assigned to").selectOption({ label: "Sam Rivera" });
  await page.getByLabel("Due date").fill("2026-11-01");
  await page.getByLabel("Repeat every (weeks; 0 = once)").fill("2");
  await page.getByLabel("Notes (optional)").fill("Fragrance free, please.");
  await page.getByRole("button", { name: "Add chore", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await roommate.reload();
  await expect(
    roommate.getByRole("button", { name: "Complete Buy hand soap" }),
  ).toBeVisible();
  await roommate
    .getByRole("button", { name: "Complete Buy hand soap" })
    .click();
  await expect(roommate.getByRole("status")).toContainText("Chore completed");
  await roommate.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    roommate.getByRole("button", { name: "Complete Buy hand soap" }),
  ).toBeVisible();
  await roommate
    .getByRole("button", { name: "Complete Buy hand soap" })
    .click();
  await page
    .getByRole("button", { name: "Record expense", exact: true })
    .click();
  await page.getByLabel("What was it for?").fill("Hand soap & trash bags");
  await page.getByLabel("Total amount (USD)").fill("12.01");
  await expect(page.getByText("$6.01", { exact: true })).toBeVisible();
  await expect(page.getByText("$6.00", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await expect(page.getByText("No confirmed debts.")).toBeVisible();
  await page.getByRole("button", { name: "Add expense", exact: true }).click();
  await page.getByLabel("What was it for?").fill("Paper towels");
  await page.getByLabel("Total amount (USD)").fill("8");
  await page.getByRole("button", { name: "Custom amounts" }).click();
  await page.getByLabel("Alex Chen's share in USD").fill("3");
  await page.getByLabel("Sam Rivera's share in USD").fill("4");
  await expect(
    page.getByRole("button", { name: "Save expense" }),
  ).toBeDisabled();
  await page.getByLabel("Sam Rivera's share in USD").fill("5");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await roommate.reload();
  await roommate.getByRole("button", { name: "Open menu" }).click();
  await roommate.getByRole("button", { name: "Expenses", exact: true }).click();
  for (let i = 0; i < 2; i++) {
    await roommate
      .getByRole("button", { name: "Accept", exact: true })
      .first()
      .click();
    await expect(
      roommate.getByRole("button", { name: "Accept", exact: true }),
    ).toHaveCount(1 - i);
  }
  await expect(roommate.getByLabel("Amount (USD)")).toHaveValue("11.00");
  await roommate
    .getByRole("button", { name: "Submit payment", exact: true })
    .click();
  await expect(
    roommate.getByText("Awaiting payment confirmation"),
  ).toBeVisible();
  await page.goto("/settlements");
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(page.getByText("No confirmed debts.")).toBeVisible();
  await page.goto("/");
  await page.reload();
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await page.screenshot({
    path: "docs/desktop-overview.png",
    fullPage: true,
    animations: "disabled",
  });
  await roommate.getByRole("button", { name: "Open menu" }).click();
  await roommate.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(roommate.locator(".sidebar")).not.toHaveClass(/visible/);

  await roommate.screenshot({
    path: "docs/mobile-overview.png",
    fullPage: true,
    animations: "disabled",
  });
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("button", { name: "Chores", exact: false })
    .filter({ has: page.locator("svg") })
    .first()
    .click();
  await page.getByRole("button", { name: "Completed", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Reopen Buy hand soap" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Edit Buy hand soap", exact: true })
    .click();
  await page.getByLabel("What needs doing?").fill("Buy refillable hand soap");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByText("Buy refillable hand soap", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Good to have you home." }),
  ).toBeVisible();
  await page.getByLabel("Email address").fill(`alex-ui${suffix}@test.invalid`);
  await page.getByLabel("Password", { exact: false }).fill(password);
  await page
    .getByRole("button", { name: "Log in", exact: true })
    .last()
    .click();
  await expect(page.locator(".sidebar")).toContainText("SSR · Apartment 402");
  expect(errors).toEqual([]);
  await context.close();
});
