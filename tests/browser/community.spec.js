import { test, expect } from "@playwright/test";
import pg from "pg";
import AxeBuilder from "@axe-core/playwright";
process.loadEnvFile(".env.test");
if (!new URL(process.env.DATABASE_URL).pathname.endsWith("_test"))
  throw Error("Dedicated test database required");
test("manual user creation, forced password, invitations, anonymous chat, reports, recurring comments, leave and notifications", async ({
  page,
  browser,
}) => {
  test.setTimeout(90000);
  const suffix = Date.now(),
    password = "community-admin-password",
    temporary = "temporary-password-123",
    newpass = "permanent-password-456";
  const headers = { "X-Dwell-Request": "1", "X-Forwarded-For": "192.0.2.128" };
  await page.context().setExtraHTTPHeaders(headers);
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const ctx = await browser.newContext({
    locale: "en-US",
    extraHTTPHeaders: { ...headers, "X-Forwarded-For": "192.0.2.129" },
  });
  const peer = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  peer.on("pageerror", (e) => errors.push(e.message));
  const call = async (p, path, method = "get", data, status = 200) => {
    const r = await p.request[method]("/api" + path, { data });
    expect(r.status(), await r.text()).toBe(status);
    return r.json();
  };
  try {
    const { user: admin } = await call(
      page,
      "/auth/register",
      "post",
      {
        name: "Community Admin",
        email: `community-admin-${suffix}@test.invalid`,
        password,
      },
      201,
    );
    await db.query("UPDATE users SET is_admin=true WHERE id=$1", [admin.id]);
    const home = await call(
      page,
      "/households",
      "post",
      { name: `Community home ${suffix}` },
      201,
    );
    await page.goto("/admin/community");
    await page.getByLabel("Name", { exact: true }).fill("New roommate");
    await page
      .getByLabel("Email", { exact: true })
      .fill(`manual-ui-${suffix}@test.invalid`);
    await page
      .getByLabel("Temporary password", { exact: true })
      .fill(temporary);
    await page
      .getByLabel("Current administrator password", { exact: true })
      .fill(password);
    await page
      .getByRole("button", { name: "Create user", exact: true })
      .last()
      .click();
    await expect(page.getByRole("status")).toContainText("User created");
    await call(peer, "/auth/login", "post", {
      email: `manual-ui-${suffix}@test.invalid`,
      password: temporary,
    });
    await peer.goto("/");
    await expect(
      peer.getByRole("heading", { name: "Change your temporary password" }),
    ).toBeVisible();
    await peer.getByLabel("Current password", { exact: true }).fill(temporary);
    await peer.getByLabel("New password", { exact: true }).fill(newpass);
    await peer
      .getByRole("button", { name: "Change password", exact: true })
      .click();
    await expect(
      peer.getByRole("heading", { name: "Good to have you home." }),
    ).toBeVisible();
    await peer
      .getByLabel("Email address")
      .fill(`manual-ui-${suffix}@test.invalid`);
    await peer.getByLabel("Password", { exact: false }).fill(newpass);
    await peer
      .getByRole("button", { name: "Log in", exact: true })
      .last()
      .click();
    await page.goto("/");
    await page.getByRole("button", { name: "Our home", exact: true }).click();
    await page.getByLabel("Valid for (hours)").fill("2");
    await page
      .getByRole("button", { name: "Generate invitation", exact: true })
      .click();
    const code = await page.locator(".invite-token").first().textContent();
    await peer
      .getByRole("button", { name: "Join a household", exact: true })
      .click();
    await peer.getByLabel("Invitation code").fill(code);
    await peer.getByRole("button", { name: "Join our home" }).click();
    await expect(peer.getByRole("heading", { name: "Hey, New" })).toBeVisible();
    await peer.getByRole("button", { name: "Chat", exact: true }).click();
    const imageUrl = "https://photos.test.invalid/kitchen(1)?size=640&v=2";
    const bareLink = "https://photos.test.invalid/picture.png";
    const imageRequests = [];
    for (const tab of [page, peer]) {
      await tab.route("https://photos.test.invalid/**", (route) => {
        imageRequests.push(route.request().url());
        expect(route.request().headers().referer).toBeUndefined();
        if (route.request().url() !== imageUrl)
          return route.fulfill({ status: 404, body: "" });
        return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="100%" height="100%" fill="green"/></svg>',
        });
      });
    }
    const input = peer.getByLabel("Message", { exact: true });
    await input.fill("Hello anonymously " + bareLink);
    await input.evaluate((el) => el.setSelectionRange(6, 6));
    await peer.getByRole("button", { name: "Insert image" }).click();
    const insert = peer.getByRole("dialog", { name: "Insert image" });
    await expect(
      insert.getByRole("link", { name: "Upload to Postimages" }),
    ).toHaveAttribute("href", "https://postimages.org/");
    await insert
      .getByLabel("Direct image link")
      .fill("http://photos.test.invalid/image");
    await insert.getByRole("button", { name: "Insert into message" }).click();
    await expect(insert.getByRole("alert")).toBeVisible();
    await insert.getByLabel("Direct image link").fill(imageUrl);
    await insert.getByRole("button", { name: "Insert into message" }).click();
    await expect(input).toHaveValue(
      `Hello [img]${imageUrl}[/img]anonymously ${bareLink}`,
    );
    expect(imageRequests).toEqual([]);
    await peer.getByLabel("Post anonymously").check();
    await peer.getByRole("button", { name: "Send", exact: true }).click();
    const image = peer.getByRole("img", { name: "Shared image" });
    await expect(image).toHaveJSProperty("naturalWidth", 1200);
    const desktopSize = peer.viewportSize();
    await peer.setViewportSize({ width: 375, height: 812 });
    expect(
      await image.evaluate(
        (el) => el.clientWidth <= el.closest(".message-body").clientWidth,
      ),
    ).toBe(true);
    await peer.setViewportSize(desktopSize);
    await expect(peer.getByRole("link", { name: bareLink })).toHaveAttribute(
      "href",
      bareLink,
    );
    await expect(peer.locator(".chat-feed img")).toHaveCount(1);
    await page.reload();
    await page.getByRole("button", { name: /Chat/ }).click();
    const message = page.locator(".chat-feed article").first();
    await expect(message).toContainText("Anonymous");
    await expect(message).not.toContainText("New roommate");
    await expect(message.getByRole("img")).toHaveJSProperty(
      "naturalWidth",
      1200,
    );
    expect(imageRequests).not.toContain(bareLink);
    await message.getByRole("button", { name: "Report", exact: true }).click();
    await message.getByLabel("Reason").fill("Please review this link");
    await message.getByRole("button", { name: "Submit report" }).click();
    await expect(message.getByLabel("Reason")).not.toBeVisible();
    await page.goto("/admin/community");
    await page.getByRole("button", { name: "Reports", exact: true }).click();
    const report = page
      .locator(".v2-record")
      .filter({ hasText: "Please review this link" })
      .first();
    await expect(report).toContainText("New roommate");
    await report.getByText("Moderate message", { exact: true }).click();
    await report
      .getByLabel("Reason", { exact: true })
      .first()
      .fill("Test moderation");
    await report
      .getByRole("button", { name: "Hide message", exact: true })
      .click();
    await report
      .getByLabel("Resolution", { exact: true })
      .fill("Hidden after review");
    await report
      .getByRole("button", { name: "Resolve report", exact: true })
      .click();
    await expect(report.getByRole("heading")).toContainText("resolved");
    await peer.reload();
    await peer.getByRole("button", { name: "Chat", exact: true }).click();
    await expect(peer.locator(".chat-feed")).toContainText(
      "This message was hidden by an administrator.",
    );
    await expect(peer.locator(".chat-feed img")).toHaveCount(0);
    const { user } = await call(peer, "/auth/me");
    const chore = await call(
      page,
      "/chores",
      "post",
      {
        title: "Weekly cleaning",
        assignee_id: user.id,
        due_date: "2026-11-01",
        every_weeks: 2,
      },
      201,
    );
    await call(peer, "/chores/" + chore.id, "patch", { completed: true });
    await peer.reload();
    await peer
      .getByRole("button", { name: "Chores", exact: false })
      .filter({ has: peer.locator("svg") })
      .first()
      .click();
    await peer.getByRole("button", { name: "Completed", exact: true }).click();
    await peer
      .getByRole("button", { name: "Comments", exact: true })
      .first()
      .click();
    const missing = "https://photos.test.invalid/missing";
    await peer.getByRole("button", { name: "Insert image" }).click();
    await expect(insert).toBeVisible();
    await peer.keyboard.press("Escape");
    await expect(insert).toHaveCount(0);
    await peer
      .getByLabel("Message", { exact: true })
      .fill(
        `Looks clean [img]${imageUrl}[/img][img]${missing}[/img] [img]data:,invalid[/img]`,
      );
    await peer.getByRole("button", { name: "Send", exact: true }).click();
    await expect(peer.getByRole("dialog")).toContainText("Looks clean");
    await expect(
      peer.getByRole("link", { name: "Image unavailable · Open original" }),
    ).toHaveAttribute("href", missing);
    await expect(image).toHaveJSProperty("naturalWidth", 1200);
    await expect(peer.getByRole("dialog")).toContainText(
      "[img]data:,invalid[/img]",
    );
    await peer.keyboard.press("Escape");
    await peer.getByRole("button", { name: "Our home", exact: true }).click();
    await peer
      .getByRole("button", { name: "Generate invitation", exact: true })
      .click();
    await peer.getByLabel("I understand and want to leave.").check();
    await peer
      .getByRole("button", { name: "Leave household", exact: true })
      .click();
    await expect(
      peer.getByRole("heading", { name: "Find your shared space." }),
    ).toBeVisible();
    await peer.getByRole("link", { name: "Settlements", exact: true }).click();
    await expect(
      peer.getByRole("heading", { name: "Settlements" }).first(),
    ).toBeVisible();
    await page.goto("/notifications");
    await expect(
      page
        .locator(".v2-record")
        .filter({ hasText: "New roommate left the household." }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Mark all read", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Notifications (0)" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "中文", exact: true }).click();
    await expect(page.getByRole("heading", { name: "通知 (0)" })).toBeVisible();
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
      path: "docs/notifications-mobile.png",
      fullPage: true,
    });
    expect(errors).toEqual([]);
  } finally {
    await db.end();
    await ctx.close();
  }
});
