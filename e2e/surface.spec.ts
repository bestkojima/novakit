import { expect, test } from "@playwright/test"

/**
 * 万用接口（Surface）的端到端回归点：
 * 1. 配置文件生成的界面能被渲染器画出来（没有一行 JSX）
 * 2. dataModel 里的文案确实被解析到了节点上
 * 3. 组件里的动作能变成一句 A2UI 用户动作回传给 agent
 */
test.describe("Surface 通用组件接口", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/?demo=fixtures")
  })

  test("配置文件驱动的界面正常渲染", async ({ page }) => {
    const surface = page.locator('[data-surface-id="lesson-vector"]')
    await expect(surface).toBeVisible({ timeout: 15000 })
    await expect(surface).toHaveAttribute("data-surface-catalog", "novakit")

    // 标题与副标题都来自 dataModel，不是硬编码在节点里
    await expect(surface.getByText("把 a + b 的终点拖到 (2, 2)")).toBeVisible()
    await expect(
      surface.getByText("端点可以用鼠标、手指拖，也可以聚焦后用方向键微调。")
    ).toBeVisible()

    await expect(surface.getByRole("button", { name: "让 agent 讲解这一步" })).toBeVisible()
    await expect(surface.getByRole("button", { name: "换一道同类型" })).toBeVisible()
  })

  test("点击按钮把结构化动作回传给 agent", async ({ page }) => {
    const surface = page.locator('[data-surface-id="lesson-vector"]')
    await surface.getByRole("button", { name: "换一道同类型" }).click()

    const action = page.getByText(/A2UI user action:/).last()
    await expect(action).toBeVisible()
    await expect(action).toContainText('"name":"next-variant"')
    await expect(action).toContainText('"surfaceId":"lesson-vector"')
    await expect(action).toContainText('"nodeId":"variant"')
  })
})
