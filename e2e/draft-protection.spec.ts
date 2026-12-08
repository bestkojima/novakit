import { expect, test } from "@playwright/test"

for (const width of [320, 1440]) {
  test(`未发送草稿：取消保留，确认才清空（${width}px）`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 })
    await page.goto("/")
    const input = page.getByLabel("消息输入框")
    const draft = "已知抛物线经过两点，请构造一个反例，并说明第三个条件是否必要。"
    const newChat = async () => {
      if (width === 320) await page.getByRole("button", {name:"打开会话列表"}).click()
      await page.getByRole("button", {name:"新建对话"}).click()
    }
    const dialog = page.getByRole("alertdialog", { name: "放弃未发送的草稿？" })
    await newChat()
    await expect(dialog).toHaveCount(0)
    await input.fill(draft)
    await newChat()
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole("button", {name:"继续编辑"})).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    await expect(input).toHaveValue(draft)
    await expect(input).toBeFocused()
    await newChat()
    await dialog.getByRole("button", {name:"放弃草稿"}).click()
    await expect(input).toHaveValue("")
  })
}

test("首页建议不会覆盖未发送的问题", async ({ page }) => {
  await page.goto("/")
  const input = page.getByLabel("消息输入框")
  await input.fill("先帮我把课堂作业分成三个步骤。")
  await page.getByRole("button", {name:"用交互图讲讲一次函数"}).click()
  const dialog = page.getByRole("alertdialog", {name:"放弃未发送的草稿？"})
  await dialog.getByRole("button", {name:"继续编辑"}).click()
  await expect(input).toHaveValue("先帮我把课堂作业分成三个步骤。")
  await expect(page.locator('[data-slot="message-scroller-item"]')).toHaveCount(0)
})

test("侧栏示例只在确认后切换并预填", async ({ page }) => {
  await page.goto("/")
  const input = page.getByLabel("消息输入框")
  const original = "这是我还未发出的原问题"
  await input.fill(original)
  await page.getByRole("button", {name:"示例对话"}).click()
  const sample = page.getByRole("button", {name:"一次函数探究",exact:true})
  const dialog = page.getByRole("alertdialog", {name:"放弃未发送的草稿？"})
  await sample.click()
  await dialog.getByRole("button", {name:"继续编辑"}).click()
  await expect(input).toHaveValue(original)
  await expect(sample).not.toHaveAttribute("aria-current", "true")
  await sample.click()
  await dialog.getByRole("button", {name:"放弃草稿"}).click()
  await expect(sample).toHaveAttribute("aria-current", "true")
  await expect(input).toHaveValue(/一次函数/)
})

test("旧版互动示例链接不静默丢弃草稿", async ({ page }) => {
  await page.goto("/")
  const input = page.getByLabel("消息输入框")
  const draft = "先留着我的草稿"
  await input.fill(draft)
  const link = page.getByRole("link", {name:"查看旧版互动示例"})
  const dialog = page.getByRole("alertdialog", {name:"放弃未发送的草稿？"})
  await link.click()
  await dialog.getByRole("button", {name:"继续编辑"}).click()
  await expect(input).toHaveValue(draft)
  await expect(page).not.toHaveURL(/demo=fixtures/)
  await link.click()
  await dialog.getByRole("button", {name:"放弃草稿"}).click()
  await expect(page).toHaveURL(/demo=fixtures/)
})
