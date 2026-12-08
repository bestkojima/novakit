import { expect, test } from "@playwright/test"

for (const width of [320, 820, 1440]) {
  test(`组件展示在 ${width}px 可操作，且不调用接口`, async ({page}) => {
    await page.setViewportSize({width,height:880})
    const requests: string[] = []
    page.on("request", r => { if (/\/(agui|api|llm)\//.test(new URL(r.url()).pathname)) requests.push(r.url()) })
    await page.goto("/components/")
    await expect(page.getByRole("heading",{name:"NovaKit 组件展示"})).toBeVisible()
    const input = page.getByLabel("消息输入框")
    await input.fill("本地演示一下")
    await input.press("Enter")
    await expect(page.getByText("本地回显：本地演示一下")).toBeVisible()
    await page.getByRole("button",{name:"结束本地演示"}).click()
    await page.getByLabel("工具状态").selectOption("interrupted")
    await expect(page.getByText("Interrupted 生成练习预览")).toBeVisible()
    await page.getByRole("slider",{name:"斜率 k"}).press("ArrowRight")
    await expect(page.getByTestId("linear-equation")).toContainText("y = 2x")
    await page.getByLabel("题卡状态").selectOption("invalid")
    await expect(page.getByText("当前题目参数超出图示范围。")).toBeVisible()
    await page.getByLabel("题卡状态").selectOption("valid")
    await expect(page.getByRole("slider",{name:"斜率 k"})).toBeVisible()
    await page.getByRole("button",{name:"深色模式"}).click()
    await expect(page.getByRole("button",{name:"深色模式"})).toHaveAttribute("aria-pressed","true")
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(requests).toEqual([])
  })
}

for (const width of [320, 820, 1440]) {
  test(`共用 AI Elements 状态样例在 ${width}px 全程离线`, async ({ page }) => {
    await page.setViewportSize({ width, height: 880 })
    const apiRequests: string[] = []
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname
      if (["fetch", "xhr"].includes(request.resourceType()) || /^\/(agui|api|llm|workbench-api)(\/|$)/.test(path)) {
        apiRequests.push(request.url())
      }
    })
    await page.goto("/components/")
    await page.getByRole("link", { name: "AI Elements", exact: true }).click()
    await expect(page).toHaveURL(/#ai-elements$/)
    const section = page.locator("#ai-elements")
    await expect(section.getByRole("heading", { name: "AI Elements 工作台组件" })).toBeVisible()
    await expect(section.getByText("离线示例", { exact: true })).toBeVisible()
    const state = section.getByLabel("消息示例")
    const tool = section.getByLabel("工具示例")
    const toggle = section.getByRole("button", { name: "工具活动 1", exact: true })
    const details = section.getByRole("region", { name: "工具活动详情", exact: true })
    await expect(toggle).toHaveAttribute("aria-expanded", "false")
    await toggle.press("Enter")
    await expect(details).toContainText("已有成果")
    await toggle.press("Space")
    await expect(details).toBeHidden()
    await expect(toggle).toBeFocused()
    await tool.selectOption("failed")
    await toggle.press("Enter")
    await expect(details).toContainText("暂时无法读取当前任务成果")
    await tool.selectOption("none")
    await expect(section.getByRole("button", { name: /^工具活动/ })).toHaveCount(0)
    await state.selectOption("pending")
    await expect(section.getByText("等待回复（示例状态）")).toBeVisible()
    await state.selectOption("recovery")
    await expect(section.getByText(/此展台不发送请求/)).toBeVisible()
    await state.selectOption("long")
    await expect(section.getByText(/deliberately_long_unbroken/)).toBeVisible()
    const input = section.getByLabel("AI Elements 示例消息")
    await input.fill("不用联网的独立样例")
    const compact = section.getByRole("button", { name: "窄版", exact: true })
    await compact.click()
    await expect(compact).toHaveAttribute("aria-pressed", "true")
    await expect(input).toHaveValue("不用联网的独立样例")
    await section.getByRole("button", { name: "本地回显", exact: true }).click()
    await expect(section.getByText("AI Elements 本地回显：不用联网的独立样例")).toBeVisible()
    await expect(input).toHaveValue("")
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(apiRequests).toEqual([])
  })
}
