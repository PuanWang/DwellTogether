import { test, expect } from "@playwright/test";
import pg from "pg";
import AxeBuilder from "@axe-core/playwright";
process.loadEnvFile(".env.test");
if (!new URL(process.env.DATABASE_URL).pathname.endsWith("_test"))
  throw Error("Language tests require a dedicated test database.");
test("browser language detection, manual override, persistence and blocked storage", async ({
  browser,
}) => {
  for (const [locale, expected] of [
    ["zh-CN", "zh-CN"],
    ["zh-TW", "zh-CN"],
    ["en-US", "en-US"],
  ]) {
    const ctx = await browser.newContext({
      extraHTTPHeaders: { "X-Forwarded-For": "192.0.2.124" },
      locale,
    });
    const page = await ctx.newPage();
    await page.goto("http://127.0.0.1:3001");
    await expect(page.locator("html")).toHaveAttribute("lang", expected);
    await ctx.close();
  }
  const ctx = await browser.newContext({
    extraHTTPHeaders: { "X-Forwarded-For": "192.0.2.124" },
    locale: "zh-CN",
  });
  const page = await ctx.newPage();
  await page.goto("http://127.0.0.1:3001");
  await page.getByLabel("邮箱地址").fill("draft@example.com");
  await page.getByRole("button", { name: "English", exact: true }).click();
  await expect(page.getByLabel("Email address")).toHaveValue(
    "draft@example.com",
  );
  await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Good to have you home." }),
  ).toBeVisible();
  await page.goto("http://127.0.0.1:3001/admin");
  await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
  await page.getByRole("button", { name: "中文", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "欢迎回家。" })).toBeVisible();
  await ctx.close();
  const blocked = await browser.newContext({
    extraHTTPHeaders: { "X-Forwarded-For": "192.0.2.124" },
    locale: "zh-CN",
  });
  await blocked.addInitScript(() => {
    Object.defineProperty(Storage.prototype, "getItem", {
      value() {
        throw Error("blocked");
      },
    });
    Object.defineProperty(Storage.prototype, "setItem", {
      value() {
        throw Error("blocked");
      },
    });
  });
  const bp = await blocked.newPage();
  await bp.goto("http://127.0.0.1:3001");
  await expect(bp.getByRole("heading", { name: "欢迎回家。" })).toBeVisible();
  await bp.getByRole("button", { name: "English", exact: true }).click();
  await expect(
    bp.getByRole("heading", { name: "Good to have you home." }),
  ).toBeVisible();
  await blocked.close();
});
test("Chinese household and administrator workflows preserve user content", async ({
  browser,
}) => {
  const ctx = await browser.newContext({
    extraHTTPHeaders: { "X-Forwarded-For": "192.0.2.124" },
    locale: "zh-CN",
    viewport: { width: 1440, height: 1000 },
  });
  const page = await ctx.newPage();
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const suffix = Date.now();
  const homeName = `中文合租之家 ${suffix}`;
  const renamedHome = `新的中文家庭 ${suffix}`;
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto("http://127.0.0.1:3001");
    await page.getByLabel("邮箱地址").fill(`zh-${Date.now()}@test.invalid`);
    await page
      .getByLabel("密码", { exact: false })
      .fill("chinese-test-password");
    await page
      .getByRole("button", { name: "登录", exact: true })
      .last()
      .click();
    await expect(page.getByRole("alert")).toHaveText("邮箱或密码不正确。");
    await page.getByRole("button", { name: "注册", exact: true }).click();
    await page.getByLabel("你的姓名").fill("中文测试");
    await page.getByRole("button", { name: "创建账号", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "找到你们共同的家。" }),
    ).toBeVisible();
    await page.getByLabel("家庭名称", { exact: false }).fill(homeName);
    await page.getByRole("button", { name: "创建我们的家" }).click();
    await expect(page.getByRole("heading", { name: /你好，/ })).toBeVisible();
    await page
      .getByRole("button", { name: "添加家务", exact: true })
      .first()
      .click();
    await page.getByLabel("需要做什么？").fill("Overview");
    await page
      .getByRole("button", { name: "添加家务", exact: true })
      .last()
      .click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await expect(page.getByText("Overview", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "记录费用", exact: true }).click();
    await page.getByLabel("费用用途").fill("公共用品");
    await page.getByLabel("总金额（美元）").fill("10.01");
    await page.getByRole("button", { name: "自定义金额", exact: true }).click();
    await page.getByLabel("中文测试的分摊金额（美元）").fill("9");
    await expect(page.getByRole("button", { name: "保存费用" })).toBeDisabled();
    await page.getByLabel("中文测试的分摊金额（美元）").fill("10.01");
    await page.getByRole("button", { name: "保存费用" }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await page.getByRole("button", { name: "账本", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "结算", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: /公共用品/ })).toBeVisible();
    const { user } = await (
      await ctx.request.get("http://127.0.0.1:3001/api/auth/me")
    ).json();
    await db.query("UPDATE users SET is_admin=true WHERE id=$1", [user.id]);
    await page.goto("http://127.0.0.1:3001/admin");
    await expect(
      page.getByRole("heading", { name: "管理员面板", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "家庭", exact: true }).click();
    await page.getByLabel("搜索家庭", { exact: true }).fill(homeName);
    await page.getByRole("button", { name: "搜索", exact: true }).click();
    await page
      .getByRole("button", { name: "重命名", exact: true })
      .last()
      .click();
    await page.getByLabel("家庭名称").fill(renamedHome);
    await page.getByRole("button", { name: "确认修改" }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await page.getByRole("button", { name: "操作日志", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "家庭已重命名" }).first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "English", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Household renamed" }).first(),
    ).toBeVisible();
    await expect(
      page.getByText(`${homeName} → ${renamedHome}`, { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "中文", exact: true }).click();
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
      path: "test-results/chinese-admin-mobile.png",
      fullPage: true,
    });
    await page.goto("http://127.0.0.1:3001");
    await expect(page.getByText("Overview", { exact: true })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: "test-results/chinese-mobile.png",
      fullPage: true,
    });
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
    await db.end();
  }
});
