import { expect, test } from "@playwright/test"

/**
 * 两个数学块的回归点：
 * 1. 向量端点必须能只用键盘移动到目标位（拖拽之外的可达路径）
 * 2. 判定结果必须进 role=status，读屏能读到
 * 3. 步骤链的上移/下移按钮必须在没有指针拖拽时也能完成排序
 */
test.describe("K-12 数学块", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/?demo=fixtures")
  })

  test("向量块：键盘移动端点后判定通过", async ({ page }) => {
    await expect(page.getByText("拖动 a、b 的端点，让 a+b 正好落在 (2, 2)。")).toBeVisible()

    // 页面里还有一张由配置文件生成的同款向量图，这里只操作消息里的原始那块
    const handleB = page.getByRole("button", { name: /向量 b 的终点/ }).first()
    await handleB.focus()
    // 初始 b = (-1, 2)，sum = (2, 3)；按两次 ↓（步长 0.5）把 b 变成 (-1, 1)
    await handleB.press("ArrowDown")
    await handleB.press("ArrowDown")
    await expect(handleB).toHaveAttribute("aria-label", /当前 \(-1, 1\)/)

    await page.getByRole("button", { name: "检查", exact: true }).first().click()
    await expect(page.getByRole("status").filter({ hasText: "对了" })).toBeVisible()
    await handleB.press("ArrowDown")
    await expect(handleB).toHaveAttribute("aria-label", /当前 \(-1, 0.5\)/)
    await expect(page.getByRole("status").filter({ hasText: "对了" })).toHaveCount(0)
    await page.getByRole("button", { name: "检查", exact: true }).first().click()
    await expect(page.getByRole("status").filter({ hasText: /2, 1.5/ })).toBeVisible()
  })

  test("步骤链：先用按钮排错再排对", async ({ page }) => {
    await expect(page.getByText("把解方程 2x − 1 = 5 的三步排回正确顺序。")).toBeVisible()

    await page.getByRole("button", { name: "检查顺序" }).click()
    await expect(page.getByRole("status").filter({ hasText: "第 1 步的位置不对" })).toBeVisible()

    // 正确顺序 add → divide → check，初始是 divide / check / add
    await page.getByRole("button", { name: "上移第 3 步" }).click()
    await page.getByRole("button", { name: "上移第 2 步" }).click()

    await page.getByRole("button", { name: "检查顺序" }).click()
    await expect(page.getByRole("status").filter({ hasText: "顺序全对" })).toBeVisible()
  })

  test("步骤链：逐步讲解按正确顺序展开", async ({ page }) => {
    await page.getByRole("button", { name: "逐步讲解" }).click()
    await expect(page.getByText(/^第 1 步：/)).toBeVisible()
    await expect(page.getByText(/^第 2 步：/)).toBeVisible({ timeout: 4000 })
  })
})
