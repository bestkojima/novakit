import { test, expect } from "@playwright/test"

/**
 * 轨迹回放：不起任何后端，只读 public/traces/plan.jsonl。
 *
 * 这条用例锁的是三件事：
 *   1. JSONL 轨迹格式没变（`npm run agui:traces` 重新导出后若坏了，这里先红）
 *   2. 回放确实走 SSE 解析，而不是「把事件直接塞给 reducer」
 *   3. 界面在「完全没有后端」的条件下也能完整渲染
 */
test("轨迹回放：不启后端也能完整渲染", async ({ page }) => {
  const errors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))

  await page.goto("/?agui=trace&trace=/traces/plan.jsonl")

  // 回放内容与输入无关：轨迹是录好的，这里只负责触发一轮 run
  const box = page.getByLabel("消息输入框")
  await box.fill("随便问一句")
  await box.press("Enter")

  // 卡片来自 STATE_SNAPSHOT，随后被 STATE_DELTA 原地更新
  await expect(page.getByText("定义 ModelProvider 接口")).toBeVisible({
    timeout: 15_000,
  })
  // 正文来自 TEXT_MESSAGE_CONTENT，逐条流式出现
  await expect(page.getByText(/Plan 用状态而不是百分比表达进度/)).toBeVisible({
    timeout: 15_000,
  })

  expect(errors).toEqual([])
})
