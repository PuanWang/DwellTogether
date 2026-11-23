import { test, expect } from "@playwright/test";

const password = "roommates-demo-password";
const headers = {
  "X-Dwell-Request": "1",
  "X-Forwarded-For": "192.0.2.181",
};

test("one browser keeps household accounts, tab selections and logouts independent", async ({
  page,
  context,
  request,
}) => {
  const suffix = Date.now();
  async function member(client, name) {
    const email = `${name}-${suffix}@test.invalid`;
    const registered = await client.post("/api/auth/register", {
      headers,
      data: { email, password, name },
    });
    expect(registered.status()).toBe(201);
    const { user } = await registered.json();
    const household = await client.post("/api/households", {
      headers,
      data: { name: `${name} House` },
    });
    expect(household.status()).toBe(201);
    return user;
  }
  // Begin with the original single-account cookie to cover existing logins.
  const alice = await member(context.request, "Alice");
  const sam = await member(request, "Sam");
  await context.setExtraHTTPHeaders(headers);
  const secondTab = await context.newPage();
  await secondTab.goto("/");
  await page.goto("/");
  const home = (tab, name) =>
    expect(tab.locator(".topbar-location")).toContainText(`${name} House`);
  const open = (tab) =>
    tab.getByRole("button", { name: "Switch account", exact: true }).click();
  const add = async () => {
    await open(page);
    await page
      .getByRole("button", { name: "Add account", exact: true })
      .click();
  };
  const login = async (pass) => {
    await page.getByLabel("Email address").fill(sam.email);
    await page.getByLabel("Password", { exact: false }).fill(pass);
    await page
      .getByRole("button", { name: "Log in", exact: true })
      .last()
      .click();
  };
  await home(page, "Alice");
  await add();
  await login("wrong-password");
  await expect(page.getByRole("alert")).toContainText(
    "Email or password is incorrect.",
  );
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await home(page, "Alice");
  await add();
  await login(password);
  await home(page, "Sam");
  await home(secondTab, "Alice");

  await page.reload();
  await home(page, "Sam");
  await secondTab.reload();
  await home(secondTab, "Alice");

  await page.setViewportSize({ width: 375, height: 812 });
  await open(page);
  const picker = page.getByRole("dialog");
  await expect(picker.locator('[aria-current="true"]')).toContainText(
    sam.email,
  );
  await picker.getByRole("button", { name: new RegExp(alice.email) }).click();
  await home(page, "Alice");
  await add();
  await login(password);
  await home(page, "Sam");
  await open(page);
  await expect(picker.locator(".account-row")).toHaveCount(2);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Chat", exact: false }).last().click();
  await expect(page.getByText("Live updates", { exact: true })).toBeVisible();
  await page
    .getByLabel("Message", { exact: true })
    .fill("Sam's private household message");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator(".chat-feed")).toContainText(
    "Sam's private household message",
  );
  await secondTab
    .getByRole("button", { name: "Chat", exact: false })
    .first()
    .click();
  await expect(
    secondTab.getByText("Live updates", { exact: true }),
  ).toBeVisible();
  await expect(secondTab.locator(".chat-feed")).not.toContainText(
    "Sam's private household message",
  );

  await page.getByRole("button", { name: "Our home", exact: true }).click();
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await home(page, "Alice");
  await open(page);
  await expect(picker.locator(".account-row")).toHaveCount(1);
  await expect(picker).not.toContainText(sam.email);
  expect(
    (
      await context.request.get("/api/auth/me", {
        headers: { ...headers, "X-Dwell-Account": String(sam.id) },
      })
    ).status(),
  ).toBe(401);
  await page.keyboard.press("Escape");

  await secondTab.getByRole("button", { name: "Log out", exact: true }).click();
  await expect(
    secondTab.getByRole("heading", { name: "Good to have you home." }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Good to have you home." }),
  ).toBeVisible();
});

test("password changes and primary logout preserve other signed-in accounts", async ({
  page,
  context,
}) => {
  const ids = [];
  for (const name of ["Alex", "Robin", "Kim"]) {
    const result = await context.request.post("/api/auth/register", {
      headers,
      data: {
        addAccount: true,
        name,
        email: `${name}-${Date.now()}@test.invalid`,
        password,
      },
    });
    expect(result.status()).toBe(201);
    ids.push((await result.json()).user.id);
  }
  const [alex, robin, kim] = ids;
  async function accounts() {
    const response = await context.request.get("/api/auth/accounts", {
      headers,
    });
    return (await response.json()).accounts.map((account) => account.id);
  }
  await context.setExtraHTTPHeaders(headers);
  await page.goto("/");
  await page.getByRole("button", { name: "Switch account" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Robin/ }).click();
  await page.goto("/account");
  await page.getByLabel("Current password").fill(password);
  await page.getByLabel("New password").fill(password + "-changed");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText(/Hi Alex/)).toBeVisible();
  expect(await accounts()).toEqual([alex, kim]);
  expect(
    (
      await context.request.get("/api/auth/me", {
        headers: { ...headers, "X-Dwell-Account": String(robin) },
      })
    ).status(),
  ).toBe(401);

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByText(/Hi Kim/)).toBeVisible();
  expect(await accounts()).toEqual([kim]);
  await page.reload();
  await expect(page.getByText(/Hi Kim/)).toBeVisible();
});
