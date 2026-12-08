import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("mobile dashboard reviews, separate debts, bilingual navigation and chat", async ({
  browser,
}) => {
  test.setTimeout(90000);
  const baseURL = process.env.TEST_URL || "http://127.0.0.1:3001";
  if (!/^http:\/\/127\.0\.0\.1:3001\/?$/.test(baseURL))
    throw new Error("UI fixtures require the local test server");
  const contexts = [];
  const errors = [];
  const suffix = Date.now();
  async function member(name, index) {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 390, height: 844 },
      locale: "zh-CN",
      extraHTTPHeaders: {
        "X-Dwell-Request": "1",
        "X-Forwarded-For": `192.0.2.${140 + index}`,
      },
    });
    contexts.push(context);
    const call = async (path, data) => {
      const response = await context.request.post(`/api${path}`, { data });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    };
    const { user } = await call("/auth/register", {
      name,
      email: `design-${suffix}-${index}@test.invalid`,
      password: "design-test-password-123",
    });
    return { context, user, call };
  }
  async function scan(page) {
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      result.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({
          target: n.target,
          summary: n.failureSummary,
        })),
      })),
    ).toEqual([]);
  }
  try {
    const a = await member("林晓", 0);
    const b = await member("Alex Chen", 1);
    const c = await member("周宁", 2);
    const home = await a.call("/households", {
      name: "枫叶小屋 · Maple House",
    });
    for (const roommate of [b, c]) {
      const invite = await a.call("/invitations", { hours: 24 });
      await roommate.call("/households/join", { code: invite.code });
    }
    async function expense(payer, receiver, title, amount, accept = true) {
      const e = await payer.call("/expenses", {
        household_id: home.id,
        title,
        amount,
        payer_id: payer.user.id,
        split_mode: "equal",
        shares: [{ user_id: receiver.user.id }],
      });
      if (accept)
        await receiver.call(`/expenses/${e.id}/decision`, { accept: true });
      return e;
    }
    // Equal incoming/outgoing balances must remain visible; a net zero is not settled.
    await expense(b, a, "周末一起做饭", "18.50");
    await expense(a, c, "厨房清洁用品", "18.50");
    await expense(b, a, "新买的咖啡豆", "12.00", false);
    await c.call("/repayments", {
      from_id: c.user.id,
      to_id: a.user.id,
      household_id: home.id,
      amount: "5.00",
    });
    const date = new Date();
    date.setDate(date.getDate() + 1);
    for (const title of ["给阳台的植物浇水", "整理厨房和公共区域"]) {
      await a.call("/chores", {
        title,
        assignee_id: a.user.id,
        due_date: date.toISOString().slice(0, 10),
        every_weeks: 0,
      });
    }
    await b.call("/messages", {
      household_id: home.id,
      body: "今晚一起做饭吗？冰箱里还有番茄和鸡蛋。",
      anonymous: false,
    });
    await a.call("/messages", {
      household_id: home.id,
      body: "好呀，我回来顺路买点水果 🍊",
      anonymous: false,
    });
    const page = await a.context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await expect(page.locator(".bottom-nav")).toBeVisible();
    await expect(page.locator(".sidebar")).not.toBeVisible();
    await expect(page.locator(".attention-card")).toContainText(
      "有 2 项等待你确认",
    );
    await expect(page.locator(".balance-totals strong")).toHaveText([
      "US$18.50",
      "US$18.50",
    ]);
    await expect(
      page.getByRole("button", { name: "完成：给阳台的植物浇水", exact: true }),
    ).toBeInViewport();
    await scan(page);
    await page.screenshot({
      path: "docs/redesigned-mobile.png",
      animations: "disabled",
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect(page.locator(".sidebar")).toBeVisible();
    await expect(page.locator(".bottom-nav")).not.toBeVisible();
    await page.screenshot({
      path: "docs/redesigned-desktop.png",
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".attention-card").click();
    await expect(
      page.getByRole("button", { name: /待你确认/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".expense-request")).toHaveCount(1);
    await expect(page.locator(".payment-record")).toHaveCount(1);
    await scan(page);
    await page.screenshot({
      path: "docs/redesigned-ledger.png",
      fullPage: true,
      animations: "disabled",
    });
    await page
      .locator(".expense-request")
      .getByRole("button", { name: "确认", exact: true })
      .click();
    await expect(page.locator(".expense-request")).toHaveCount(0);
    await page
      .locator(".payment-record")
      .getByRole("button", { name: "确认", exact: true })
      .click();
    await expect(page.getByText("都处理好了。", { exact: true })).toBeVisible();
    await page
      .locator(".bottom-nav")
      .getByRole("button", { name: "今日", exact: true })
      .click();
    await expect(page.locator(".attention-card")).toHaveCount(0);
    await expect(page.locator(".balance-totals strong")).toHaveText([
      "US$30.50",
      "US$13.50",
    ]);
    await page
      .locator(".bottom-nav")
      .getByRole("button", { name: /聊天/ })
      .click();
    await expect(page.locator(".chat-feed")).toContainText("今晚一起做饭吗");
    await expect(page.locator(".chat-message.mine")).toContainText(
      "顺路买点水果",
    );
    await page.getByLabel("消息", { exact: true }).fill("我会带钥匙，晚点见！");
    await expect(
      page.getByRole("button", { name: "发送", exact: true }),
    ).toBeInViewport();
    await page.getByRole("button", { name: "发送", exact: true }).click();
    await expect(page.locator(".chat-feed")).toContainText("晚点见");
    await scan(page);
    await page.screenshot({
      path: "docs/redesigned-chat.png",
      fullPage: true,
      animations: "disabled",
    });
    await page
      .locator(".bottom-nav")
      .getByRole("button", { name: "我家", exact: true })
      .click();
    await page.getByRole("button", { name: "English", exact: true }).click();
    await page
      .locator(".bottom-nav")
      .getByRole("button", { name: "Ledger", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Settlements", exact: true }),
    ).toBeVisible();
    for (const width of [320, 375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
