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
