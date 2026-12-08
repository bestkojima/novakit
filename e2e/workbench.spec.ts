import { expect, test, type Page } from "@playwright/test"

const suffix = () => globalThis.crypto.randomUUID().slice(0, 8)
const exact = (name: string) => ({ name, exact: true })

async function newProjectAndTask(page: Page, project: string, task: string) {
  await page.getByRole("button", exact("新建项目")).click()
  await page.getByRole("textbox", exact("项目名称")).fill(project)
  await page.getByRole("button", exact("创建项目")).click()
  await expect(page.getByTestId("workbench-project-list").getByText(project, { exact: true })).toBeVisible()
  await newTask(page, task)
}

async function newTask(page: Page, task: string) {
  await page.getByRole("button", exact("新建任务")).click()
  await page.getByRole("textbox", exact("任务标题")).fill(task)
  await page.getByRole("button", exact("创建任务")).click()
  await expect(page.getByLabel("对话消息", { exact: true })).toBeVisible()
}

async function openArtifactComposer(page: Page) {
  if (!(await page.getByLabel("任务指令", { exact: true }).isVisible())) {
    await page.getByRole("button", exact("生成成果")).click()
  }
  await expect(page.getByLabel("任务指令", { exact: true })).toBeVisible()
}

async function openInspector(page: Page) {
  const toggle = page.getByRole("button", exact("打开成果"))
  if (await toggle.isVisible()) await toggle.click()
  await expect(page.getByRole("complementary", exact("成果与审阅"))).toBeVisible()
}

async function run(page: Page, prompt: string, count: number) {
  await openArtifactComposer(page)
  await page.getByLabel("任务指令", { exact: true }).fill(prompt)
  const submitted = page.waitForResponse((res) =>
    /\/workbench-api\/tasks\/[^/]+\/runs$/.test(res.url()) && res.request().method() === "POST")
  await page.getByRole("button", exact("运行任务")).click()
  const response = await submitted
  expect(response.status(), await response.text()).toBe(202)
  const started = await response.json()
  expect(started.status).toBe("queued")
  expect(started.steps.length).toBeGreaterThan(0)
  await expect(page.getByTestId("workbench-run-card")).toHaveCount(count)
  const currentRun = page.getByTestId("workbench-run-card").last()
  await expect(currentRun.getByText(/^(排队中|运行中|已完成)$/)).toBeVisible()
  await expect(currentRun.getByRole("list", exact("执行步骤")).getByRole("listitem")).toHaveCount(3)
  await openInspector(page)
  await page.getByRole("tab", exact("预览")).click()
  await expect(page.getByTestId("workbench-file-content")).toContainText(prompt, { timeout: 15_000 })
  return started.id as string
}

test("旧聊天入口和组件库仍可访问", async ({ page }) => {
  await page.goto("/")
  await expect(page.getByLabel("消息输入框")).toBeVisible()
  await page.goto("/components/")
  await expect(page.getByRole("heading", { name: /组件/ }).first()).toBeVisible()
})

test.describe("工作台真实 API：产物、日志、审阅与跨刷新状态", () => {
  test.skip(!process.env.NOVAKIT_WORKBENCH_PORT, "Configure local workbench API and Vite proxy (NOVAKIT_WORKBENCH_PORT).")

  test("新建任务、运行、请求修改、提交修订、审阅与重开", async ({ page }) => {
    const project = `项目验收-${suffix()}`
    const task = `方案验收-${suffix()}`
    const initial = "比较两种复习方案，重点关注第一轮口算练习。"
    const revision = "调整复习方案，增加第二轮错题回顾。"
    const note = "补上每轮复习时间"
    await page.goto("/workbench/")
    await newProjectAndTask(page, project, "别选到第一个任务")
    await newTask(page, task)
    const firstRunId = await run(page, initial, 1)
    const downloaded = page.waitForEvent("download")
    await page.getByRole("button", exact("下载 Markdown")).click()
    expect((await downloaded).suggestedFilename()).toBe("执行方案.md")

    await page.getByRole("button", exact("展开执行日志")).click()
    const execution = page.getByRole("log", exact("执行日志"))
    await expect(execution).toContainText("开始：整理任务要求")
    await expect(execution).toContainText("结构检查通过，产物已保存")
    await expect(execution).not.toContainText(initial)
    await page.getByRole("tab", exact("变更")).click()
    await expect(page.getByTestId("workbench-diff-add").filter({ hasText: initial }).first()).toBeVisible()
    await page.getByRole("tab", exact("审阅")).click()
    await page.getByLabel("审阅意见").fill(note)
    await page.route("**/workbench-api/tasks/*/runs/*/review", (route) => route.abort("failed"), { times: 1 })
    await page.getByRole("button", exact("请求修改")).click()
    await expect(page.getByRole("alert")).toContainText("连接不到工作台服务")
    await expect(page.getByLabel("审阅意见")).toHaveValue(note)
    await expect(page.getByText("待审阅", { exact: true })).toBeVisible()
    await page.getByRole("button", exact("请求修改")).click()
    await expect(page.getByText("已请求修改", { exact: true }).first()).toBeVisible()

    const secondRunId = await run(page, revision, 2)
    expect(secondRunId).not.toBe(firstRunId)
    await expect(page.getByTestId("workbench-file-content")).toContainText(note)
    await page.getByRole("tab", exact("变更")).click()
    await expect(page.getByTestId("workbench-diff-remove").filter({ hasText: initial }).first()).toBeVisible()
    await expect(page.getByTestId("workbench-diff-add").filter({ hasText: revision }).first()).toBeVisible()
    await page.getByRole("tab", exact("审阅")).click()
    await page.getByRole("button", exact("通过审阅")).click()
    await expect(page.getByText("已通过", { exact: true }).first()).toBeVisible()

    await page.reload()
    await expect(page.getByLabel("对话消息", { exact: true })).toBeVisible()
    await openArtifactComposer(page)
    await expect(page.getByTestId("workbench-run-card")).toHaveCount(2)
    await openInspector(page)
    await page.getByRole("tab", exact("预览")).click()
    await expect(page.getByTestId("workbench-file-content")).toContainText(revision)
    await page.getByRole("tab", exact("审阅")).click()
    await expect(page.getByText("已通过", { exact: true }).first()).toBeVisible()

    const otherProject = `独立项目-${suffix()}`
    const otherTask = `未运行任务-${suffix()}`
    await newProjectAndTask(page, otherProject, otherTask)
    await expect(page.getByRole("heading", exact(otherTask))).toBeVisible()
    await expect(page.getByTestId("workbench-run-card")).toHaveCount(0)
    await page.getByTestId("workbench-project-list").getByRole("button", exact(project)).click()
    await expect(page.getByRole("heading", exact(task))).toBeVisible()
    await openArtifactComposer(page)
    await expect(page.getByTestId("workbench-run-card")).toHaveCount(2)
  })

  test("读取项目失败后可安全恢复，不伪造空列表", async ({ page }) => {
    await page.route("**/workbench-api/projects", (route) => route.abort("failed"))
    await page.goto("/workbench/")
    await expect(page.getByRole("alert")).toContainText("连接不到工作台服务")
    await expect(page.getByRole("button", exact("新建项目"))).toBeDisabled()
    await page.unroute("**/workbench-api/projects")
    await page.getByRole("button", exact("刷新列表")).click()
    await expect(page.getByRole("alert")).toHaveCount(0)
    await expect(page.getByRole("button", exact("新建项目"))).toBeEnabled()
  })

  for (const width of [390, 820]) {
    test(`${width}px 可以打开任务、成果与日志，没有页面横向溢出`, async ({ page }) => {
      await page.setViewportSize({ width, height: 850 })
      const project = `响应式验收-${suffix()}`
      const task = `路径验收-${suffix()}`
      await page.goto("/workbench/")
      const projectTab = page.getByRole("button", exact("项目"))
      await expect(projectTab).toBeVisible()
      await projectTab.click()
      await expect(projectTab).toHaveAttribute("aria-pressed", "true")
      await newProjectAndTask(page, project, task)
      await expect(page.getByLabel("对话消息", { exact: true })).toBeInViewport()
      for (const panel of ["成果", "日志", "任务"]) {
        const tab = page.getByRole("button", exact(panel))
        await tab.click()
        await expect(tab).toHaveAttribute("aria-pressed", "true")
        if (panel === "成果") await expect(page.getByRole("complementary", exact("成果与审阅"))).toBeVisible()
        if (panel === "日志") await expect(page.getByRole("log", exact("执行日志"))).toBeVisible()
        if (panel === "任务") await expect(page.getByRole("heading", exact(task))).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      }
      await expect(page.getByLabel("对话消息", { exact: true })).toBeVisible()
    })
  }
})
