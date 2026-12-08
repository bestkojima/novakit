import { expect, test, type Page } from "@playwright/test"

const exact = (name: string) => ({ name, exact: true })
const nonce = () => globalThis.crypto.randomUUID().slice(0, 8)
const composer = (page: Page) => page.getByLabel("对话消息", { exact: true })
const layout = (page: Page) => page.locator(".novakit-workbench")
const inspector = (page: Page) => page.getByTestId("workbench-inspector")
const thread = (page: Page) => page.getByTestId("workbench-thread")
const title = () => `布局验收-${nonce()}`

async function openTask(page: Page, task: string) {
  await page.goto("/workbench/")
  const mobileProjects = page.getByRole("button", exact("项目"))
  if (await mobileProjects.isVisible()) await mobileProjects.click()
  await page.getByRole("button", exact("新建项目")).click()
  await page.getByRole("textbox", exact("项目名称")).fill(`工作台-${nonce()}`)
  await page.getByRole("button", exact("创建项目")).click()
  await page.getByRole("button", exact("新建任务")).click()
  await page.getByRole("textbox", exact("任务标题")).fill(task)
  await page.getByRole("button", exact("创建任务")).click()
  await expect(page.getByRole("heading", exact(task))).toBeVisible()
  await expect(composer(page)).toBeInViewport()
}

async function postConversation(page: Page, prompt: string, expectedTurns: number) {
  const assistant = thread(page).getByTestId("workbench-assistant-message")
  await composer(page).fill(prompt)
  await page.getByRole("button", exact("发送消息")).click()
  await expect(assistant).toHaveCount(expectedTurns, { timeout: 12_000 })
}

async function width(page: Page) {
  return (await thread(page).boundingBox())?.width ?? 0
}

test.describe("自适应工作台：真实 API 与浏览器布局", () => {
  test.skip(!process.env.NOVAKIT_WORKBENCH_PORT, "Configure local workbench API and Vite proxy (NOVAKIT_WORKBENCH_PORT).")

  test("同一 1280px 视口，开关成果栏改变输入区密度但不重置对话", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    const task = title()
    await openTask(page, task)
    await expect(layout(page)).toHaveAttribute("data-inspector-state", "closed")
    await expect(inspector(page)).toBeHidden()
    const direct = page.getByRole("button", exact("转到生成成果"))
    const more = page.getByRole("button", exact("更多"))
    await expect(direct).toBeVisible()
    await expect(more).toBeHidden()
    const initial = await width(page)
    expect(initial).toBeGreaterThan(720)

    for (let i = 1; i <= 5; i++) {
      await postConversation(page, `第 ${i} 个测试：讨论平板聊天布局、工具轨迹和用户输入的验收要求。`, i)
    }
    const draft = "这里是还未发送的任务对话草稿"
    const input = composer(page)
    await input.fill(draft)
    await input.evaluate((element) => {
      element.setAttribute("data-qa-identity", "same")
      ;(element as HTMLTextAreaElement).setSelectionRange(3, 7)
    })
    const scroll = page.locator(".wb-conversation-scroll")
    const top = await scroll.evaluate((element) => {
      if (element.scrollHeight - element.clientHeight < 100) throw new Error("Test needs a scrollable conversation")
      element.scrollTop = 50
      return element.scrollTop
    })

    const opener = page.getByRole("button", exact("打开成果"))
    await opener.click()
    await expect(layout(page)).toHaveAttribute("data-inspector-state", "side")
    await expect(inspector(page)).toBeVisible()
    await expect.poll(() => width(page)).toBeLessThan(initial - 100)
    await expect(more).toBeVisible()
    await expect(direct).toBeHidden()
    await expect(page.getByRole("button", exact("发送消息"))).toBeEnabled()
    await more.click()
    await expect(more).toHaveAttribute("aria-expanded", "true")
    await expect(direct).toBeVisible()
    await direct.press("Escape")
    await expect(more).toHaveAttribute("aria-expanded", "false")
    await expect(more).toBeFocused()
    await expect(direct).toBeHidden()

    await page.getByRole("button", exact("展开成果")).click()
    await expect(layout(page)).toHaveAttribute("data-inspector-state", "expanded")
    await expect(inspector(page)).toBeVisible()
    await expect(thread(page)).toHaveAttribute("inert", "")
    await expect(page.getByRole("button", exact("还原成果"))).toBeFocused()
    await page.getByRole("button", exact("还原成果")).click()
    await expect(layout(page)).toHaveAttribute("data-inspector-state", "side")
    const close = page.getByRole("button", exact("关闭成果"))
    await close.press("Escape")
    await expect(layout(page)).toHaveAttribute("data-inspector-state", "closed")
    await expect(opener).toBeFocused()
    await expect(inspector(page)).toBeHidden()
    await expect.poll(() => width(page)).toBeGreaterThanOrEqual(initial - 2)
    await expect(direct).toBeVisible()
    await expect(more).toBeHidden()
    await expect(page.getByRole("heading", exact(task))).toBeVisible()
    await expect(thread(page).getByTestId("workbench-assistant-message")).toHaveCount(5)
    await expect(input).toHaveValue(draft)
    await expect(input).toHaveAttribute("data-qa-identity", "same")
    expect(await input.evaluate((element) => [(element as HTMLTextAreaElement).selectionStart, (element as HTMLTextAreaElement).selectionEnd])).toEqual([3, 7])
    await expect.poll(async () => Math.abs(await scroll.evaluate((element) => element.scrollTop) - top)).toBeLessThanOrEqual(4)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280)
  })

  test("点击实际生成的成果入口重新打开审阅栏", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 820 })
    await openTask(page, title())
    await page.getByRole("button", exact("生成成果")).click()
    const artifactPrompt = "整理平板布局的真实验收清单"
    await page.getByLabel("任务指令", { exact: true }).fill(artifactPrompt)
    await page.getByRole("button", exact("运行任务")).click()
    const artifact = thread(page).getByRole("button", exact("artifacts/执行方案.md"))
    await expect(artifact).toBeVisible({ timeout: 12_000 })
    const close = page.getByRole("button", exact("关闭成果"))
    if (await close.isVisible()) await close.click()
    await expect(inspector(page)).toBeHidden()
    await artifact.click()
    await expect(inspector(page)).toBeVisible()
    await expect(page.getByTestId("workbench-file-content")).toContainText(artifactPrompt)
    await page.getByRole("tab", exact("审阅")).click()
    await expect(page.getByRole("button", exact("通过审阅"))).toBeEnabled()
  })

  for (const screenWidth of [390, 820]) {
    test(`${screenWidth}px 仍走成果导航，返回同一任务和草稿`, async ({ page }) => {
      await page.setViewportSize({ width: screenWidth, height: 850 })
      const task = title()
      await openTask(page, task)
      await expect(inspector(page)).toBeHidden()
      await expect(page.getByRole("button", exact("打开成果"))).toBeHidden()
      await composer(page).fill("窄屏也保留草稿")
      const results = page.getByRole("button", exact("成果"))
      await results.click()
      await expect(results).toHaveAttribute("aria-pressed", "true")
      await expect(inspector(page)).toBeVisible()
      await page.getByRole("button", exact("任务")).click()
      await expect(inspector(page)).toBeHidden()
      await expect(page.getByRole("heading", exact(task))).toBeVisible()
      await expect(composer(page)).toHaveValue("窄屏也保留草稿")
      await expect(composer(page)).toBeInViewport()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(screenWidth)
    })
  }
})
