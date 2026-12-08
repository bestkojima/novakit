import { expect, test, type Page } from "@playwright/test"

const exact = (name: string) => ({ name, exact: true })
const token = () => globalThis.crypto.randomUUID().slice(0, 8)
const turnList = (page: Page) => page.getByTestId("workbench-conversation-turn")
const composer = (page: Page) => page.getByLabel("对话消息", { exact: true })

async function createTask(page: Page, title: string) {
  await page.getByRole("button", exact("新建任务")).click()
  await page.getByRole("textbox", exact("任务标题")).fill(title)
  await page.getByRole("button", exact("创建任务")).click()
  await expect(page.getByRole("heading", exact(title))).toBeVisible()
}

async function createProject(page: Page, title: string) {
  await page.getByRole("button", exact("新建项目")).click()
  await page.getByRole("textbox", exact("项目名称")).fill(title)
  await page.getByRole("button", exact("创建项目")).click()
  await expect(page.getByTestId("workbench-project-list").getByText(title, { exact: true })).toBeVisible()
}

async function send(page: Page, content: string, count: number) {
  await composer(page).fill(content)
  const accepted = page.waitForResponse((res) =>
    /\/workbench-api\/tasks\/[^/]+\/conversation\/turns$/.test(res.url()) && res.request().method() === "POST")
  await page.getByRole("button", exact("发送消息")).click()
  const response = await accepted
  expect(response.status(), await response.text()).toBe(202)
  await expect(turnList(page)).toHaveCount(count)
  const turn = turnList(page).last()
  await expect(turn.getByTestId("workbench-user-message")).toHaveText(content)
  const assistant = turn.getByTestId("workbench-assistant-message")
  await expect(assistant).toContainText(/\S/, { timeout: 12_000 })
  await expect(assistant).not.toHaveText(content)
  return { response, turn, assistant }
}

test.describe("任务对话：真实 Agno 本地链路", () => {
  test.skip(!process.env.NOVAKIT_WORKBENCH_PORT, "Configure local workbench API and Vite proxy (NOVAKIT_WORKBENCH_PORT).")

  test("默认对话、同任务上下文、真实工具、刷新与任务隔离", async ({ page }) => {
    const title = `对话验收-${token()}`
    await page.goto("/workbench/")
    await createProject(page, `工作台-${token()}`)
    await createTask(page, title)
    await expect(composer(page)).toBeVisible()
    await expect(page.getByRole("button", exact("运行任务"))).toHaveCount(0)

    const first = await send(page, "我们要备课，一次函数", 1)
    await expect(first.turn.getByRole("group", exact("你"))).toContainText("我们要备课，一次函数")
    await expect(first.turn.getByRole("group", exact("Nova")).getByTestId("workbench-assistant-message")).toBeVisible()
    await expect(first.turn.getByRole("button", { name: /^工具活动/ })).toHaveCount(0)
    const followUp = await send(page, "继续上一轮", 2)
    await expect(followUp.assistant).toContainText("一次函数")
    await expect(followUp.turn.getByRole("button", { name: /^工具活动/ })).toHaveCount(0)
    await expect(page.getByTestId("workbench-run-card")).toHaveCount(0)

    const toolTurn = await send(page, "查看任务成果", 3)
    await expect(toolTurn.assistant).toContainText("尚无")
    const trace = toolTurn.turn.getByRole("button", exact("工具活动 1"))
    const region = toolTurn.turn.getByRole("region", exact("工具活动详情"))
    const writes: string[] = []
    page.on("request", (request) => {
      if (request.method() !== "GET" && request.url().includes("/workbench-api/")) writes.push(request.url())
    })
    await expect(trace).toHaveAttribute("aria-expanded", "false")
    await expect(region).toBeHidden()
    await trace.press("Enter")
    await expect(trace).toHaveAttribute("aria-expanded", "true")
    // Radix renders the control association when the collapsible content exists.
    await expect(trace).toHaveAttribute("aria-controls", /\S/)
    await expect(region).toBeVisible()
    await expect(region).toHaveAttribute("id", (await trace.getAttribute("aria-controls"))!)
    const activity = region.getByTestId("workbench-tool-activity")
    await expect(activity).toHaveCount(1)
    await expect(activity).toContainText("查看任务成果")
    await expect(activity).toContainText("尚无")
    await trace.press("Space")
    await expect(trace).toHaveAttribute("aria-expanded", "false")
    await expect(region).toBeHidden()
    await expect(trace).toBeFocused()
    expect(writes).toEqual([])

    const turns = (await toolTurn.response.json()) as { id: string }
    const lookupUrl = new URL(toolTurn.response.url())
    lookupUrl.pathname = lookupUrl.pathname.replace(/\/turns$/, "")
    const records = await page.request.get(lookupUrl.toString())
    expect(records.ok()).toBeTruthy()
    const persisted = (await records.json()).turns
    expect(persisted).toHaveLength(3)
    expect(persisted[0].tools).toEqual([])
    expect(persisted[1].tools).toEqual([])
    expect(persisted[2]).toMatchObject({
      id: turns.id,
      status: "completed",
      tools: [{ label: "查看任务成果", status: "completed", summary: expect.stringContaining("尚无") }],
    })

    await page.reload()
    await expect(page.getByRole("heading", exact(title))).toBeVisible()
    await expect(turnList(page)).toHaveCount(3)
    await expect(turnList(page).nth(1).getByTestId("workbench-assistant-message")).toContainText("一次函数")
    await expect(turnList(page).last().getByRole("button", exact("工具活动 1"))).toHaveAttribute("aria-expanded", "false")
    const other = `隔离任务-${token()}`
    await createTask(page, other)
    await expect(turnList(page)).toHaveCount(0)
    const isolated = await send(page, "继续上一轮", 1)
    await expect(isolated.assistant).not.toContainText("一次函数")
    await page.getByTestId("workbench-task-list").getByText(title, { exact: true }).click()
    await expect(turnList(page)).toHaveCount(3)
  })

  test("组合输入状态不提交，Shift+Enter 换行，Enter 只发一轮", async ({ page }) => {
    await page.goto("/workbench/")
    await createProject(page, `输入验收-${token()}`)
    await createTask(page, `输入法-${token()}`)
    const input = composer(page)
    const requests: string[] = []
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/conversation/turns")) {
        requests.push(request.postDataJSON().content)
      }
    })
    await input.fill("中文输入")
    await input.dispatchEvent("keydown", { key: "Enter", code: "Enter", isComposing: true })
    await expect(input).toHaveValue("中文输入")
    await expect(turnList(page)).toHaveCount(0)
    expect(requests).toEqual([])
    await input.press("End")
    await input.press("Shift+Enter")
    await input.pressSequentially("第二行")
    await expect(input).toHaveValue("中文输入\n第二行")
    expect(requests).toEqual([])
    await input.press("Enter")
    await expect(turnList(page).first().getByTestId("workbench-assistant-message")).toBeVisible({ timeout: 12_000 })
    expect(requests).toEqual(["中文输入\n第二行"])
    await expect(turnList(page)).toHaveCount(1)
  })

  for (const width of [390, 820]) {
    test(`${width}px 下可以发消息、读取回复与切换面板`, async ({ page }) => {
      await page.setViewportSize({ width, height: 850 })
      const title = `窄屏对话-${token()}`
      await page.goto("/workbench/")
      await page.getByRole("button", exact("项目")).click()
      await createProject(page, `布局验收-${token()}`)
      await createTask(page, title)
      await expect(composer(page)).toBeInViewport()
      await send(page, "我们要备课，一次函数", 1)
      await page.getByRole("button", exact("成果")).click()
      await expect(page.getByRole("button", exact("成果"))).toHaveAttribute("aria-pressed", "true")
      await page.getByRole("button", exact("任务")).click()
      await expect(composer(page)).toBeInViewport()
      await expect(turnList(page)).toHaveCount(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    })
  }

  for (const acceptedBeforeDisconnect of [false, true]) {
    test(`断线：${acceptedBeforeDisconnect ? "服务端已接收，自动恢复且不重发" : "消息未送达，用原编号重试"}`, async ({ page }) => {
      await page.goto("/workbench/")
      await createProject(page, `断线-${token()}`)
      await createTask(page, `发送失败-${token()}`)
      const routePattern = "**/workbench-api/tasks/*/conversation/turns"
      let firstId = ""
      let postCount = 0
      page.on("request", (request) => {
        if (request.method() === "POST" && request.url().endsWith("/conversation/turns")) postCount++
      })
      await page.route(routePattern, async (route) => {
        firstId = route.request().postDataJSON().id
        if (acceptedBeforeDisconnect) {
          const actual = await route.fetch()
          expect(actual.status(), await actual.text()).toBe(202)
        }
        await route.abort("failed")
      }, { times: 1 })
      await composer(page).fill("恢复后仍然使用这条指令")
      await page.getByRole("button", exact("发送消息")).click()
      if (!acceptedBeforeDisconnect) {
        await expect(page.getByRole("alert")).toContainText(/连接|发送|确认/)
        expect(firstId).not.toBe("")
        await expect(page.getByTestId("workbench-assistant-message")).toHaveCount(0)
        await expect(composer(page)).toHaveValue("恢复后仍然使用这条指令")
        const sentAgain = page.waitForResponse((res) =>
          /\/workbench-api\/tasks\/[^/]+\/conversation\/turns$/.test(res.url()) && res.request().method() === "POST")
        await page.getByRole("button", exact("重试发送")).click()
        const confirmed = await sentAgain
        expect(confirmed.status()).toBe(202)
        expect(confirmed.request().postDataJSON().id).toBe(firstId)
      }
      await expect(turnList(page)).toHaveCount(1)
      await expect(turnList(page).first().getByTestId("workbench-assistant-message")).toContainText(/\S/, { timeout: 12_000 })
      await expect(page.getByRole("button", exact("重试发送"))).toHaveCount(0)
      expect(postCount).toBe(acceptedBeforeDisconnect ? 1 : 2)
      await page.reload()
      await expect(turnList(page)).toHaveCount(1)
    })
  }
})
