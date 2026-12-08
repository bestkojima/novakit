import { expect, test } from "@playwright/test"

for (const mode of ["local", "replay"] as const) {
  test(`一次函数卡：${mode}，移动端、键盘和判题`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(mode === "local" ? "/" : "/?agui=trace&trace=/traces/linear-explorer.jsonl")
    const input = page.getByLabel("消息输入框")
    await input.fill("用交互图讲讲一次函数")
    await input.press("Enter")
    const card = page.getByRole("region", { name: "一次函数：从两点还原直线" })
    await expect(card).toBeVisible({ timeout: 15000 })
    await expect(card.getByTestId("linear-equation")).toContainText("y = 1x + 0")
    await card.getByRole("button", { name: "检查答案" }).click()
    await expect(card.getByRole("status")).toContainText("还没同时经过")
    const slope = card.getByRole("slider", { name: "斜率 k" })
    const intercept = card.getByRole("slider", { name: "截距 b" })
    await slope.press("ArrowRight")
    await intercept.press("ArrowRight")
    await expect(card.getByTestId("linear-equation")).toContainText("y = 2x + 1")
    await card.getByRole("button", { name: "检查答案" }).click()
    await expect(card.getByRole("status")).toContainText("正确")
    if (mode === "local" && process.env.TEACHING_SCREENSHOT) {
      await card.screenshot({ path: process.env.TEACHING_SCREENSHOT })
    }
    await intercept.press("ArrowRight")
    await expect(card.getByRole("status")).toHaveText("")
    await card.getByRole("button", { name: "检查答案" }).click()
    await expect(card.getByRole("status")).toContainText("还没同时经过")
    await slope.press("ArrowLeft")
    await slope.press("ArrowLeft")
    await expect(card.getByTestId("linear-equation")).toContainText("常函数")
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })
}

test("普通聊天不强制生成教学卡", async ({ page }) => {
  await page.goto("/")
  const input = page.getByLabel("消息输入框")
  await input.fill("你好，今天想聊聊旅行。")
  await input.press("Enter")
  await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole("region", { name: "一次函数：从两点还原直线" })).toHaveCount(0)
})

test("AG-UI 断流明确提示失败，不阻塞下一条", async ({ page }) => {
  let requests = 0
  await page.route(url => url.pathname === "/agui/acceptance", (route) => {
    requests += 1
    const {threadId, runId} = route.request().postDataJSON()
    const delta = requests === 1 ? "有部分回复。" : "第二次已完成。"
    const events = [{type:"TEXT_MESSAGE_CONTENT", messageId:"test", delta}]
    const terminal = {type:"RUN_FINISHED", threadId, runId}
    return route.fulfill({
      contentType: "text/event-stream; charset=utf-8",
      body: [...events, ...(requests === 1 ? [] : [terminal])]
        .map(event => "data: " + JSON.stringify(event) + "\n\n").join(""),
    })
  })
  await page.goto("/?agui=sse&url=/agui/acceptance")
  const input = page.getByLabel("消息输入框")
  await input.fill("验证断流")
  await input.press("Enter")
  await expect(page.getByText(/连接提前中断/)).toBeVisible({ timeout: 15000 })
  await expect(page.getByText("有部分回复。")).toBeVisible()
  await input.fill("再试一次")
  await input.press("Enter")
  await expect(page.getByText("第二次已完成。")).toBeVisible()
  expect(requests).toBe(2)
})

for (const width of [320, 960]) {
  test(`新聊天入口不预填消息，${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 })
    await page.goto("/")
    await expect(page.getByRole("heading", {name:"今天想聊点什么？"})).toBeVisible()
    await expect(page.getByText("本地演示 · 未连接模型")).toBeVisible()
    await expect(page.locator('[data-slot="message-scroller-item"]')).toHaveCount(0)
    await expect(page.getByLabel("消息输入框")).toBeInViewport()
    await expect(page.getByRole("button", {name:"发送消息"})).toBeDisabled()
    await expect(page.getByRole("button", {name:"用交互图讲讲一次函数"})).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const dir = process.env.TEACHING_UI_SCREENSHOTS
    if (dir) await page.screenshot({path:`${dir}/chat-home-${width}.png`})
  })
}
