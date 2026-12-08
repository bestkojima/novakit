import { randomUUID } from "node:crypto"
import { expect, test, type APIRequestContext, type APIResponse, type BrowserContext } from "@playwright/test"

const upstream = process.env.NOVAKIT_V14_TEST_BACKEND
const alice = process.env.NOVAKIT_V14_TEST_ALICE_TOKEN ?? "novakit-local-alice"
const bob = process.env.NOVAKIT_V14_TEST_BOB_TOKEN ?? "novakit-local-bob"
if (upstream && !["127.0.0.1", "localhost", "[::1]"].includes(new URL(upstream).hostname)) {
  throw new Error("V1.4 integration tests require a loopback-only deterministic backend")
}

type Turn = {
  threadId: string
  runId: string
  messages: Array<{ id: string; role: "user"; content: string }>
  forwardedProps: { mode: "default"; retryOfRunId?: string }
}

function turn(content: string): Turn {
  return {
    threadId: randomUUID(),
    runId: randomUUID(),
    messages: [{ id: randomUUID(), role: "user", content }],
    forwardedProps: { mode: "default" },
  }
}

function send(api: APIRequestContext, token: string, body: Turn, key = randomUUID()) {
  return api.post(`${upstream}/agui/agent`, {
    data: body,
    headers: { Authorization: `Bearer ${token}`, "Idempotency-Key": key },
    timeout: 20000,
  })
}

function status(api: APIRequestContext, token: string, id: string) {
  return api.get(`${upstream}/agui/runs/${id}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
}

async function events(response: APIResponse) {
  expect(response.status()).toBe(200)
  expect(response.headers()["content-type"]).toContain("text/event-stream")
  return (await response.text()).split(/\r?\n/).filter(line => line.startsWith("data: "))
    .map(line => JSON.parse(line.slice(6)) as Record<string, unknown>)
}

async function openChat(context: BrowserContext) {
  const page = await context.newPage()
  await page.goto("/?agui=sse&url=/agui/agent")
  return page
}

test.describe("V1.4 FastAPI + Agno local integration", () => {
  test.skip(!upstream, "Set NOVAKIT_V14_TEST_BACKEND to start live deterministic-backend acceptance tests")

  test("two accounts cannot read or append to each other's conversation", async ({ request }) => {
    const a = turn("Alice integration marker")
    const b = turn("Bob integration marker")
    for (const [response, body] of await Promise.all([
      send(request, alice, a).then(response => [response, a] as const),
      send(request, bob, b).then(response => [response, b] as const),
    ])) {
      const trace = await events(response)
      expect(trace.filter(event => event.type === "RUN_FINISHED")).toEqual([
        expect.objectContaining({ threadId: body.threadId, runId: body.runId }),
      ])
    }
    const authorized = await status(request, alice, a.runId)
    expect(authorized.status()).toBe(200)
    expect(await authorized.json()).toMatchObject({
      threadId: a.threadId, runId: a.runId, messageId: a.messages[0].id, status: "completed",
    })
    expect((await request.get(`${upstream}/agui/runs/${a.runId}`)).status()).toBe(401)
    expect((await status(request, bob, a.runId)).status()).toBe(404)
    expect((await status(request, alice, b.runId)).status()).toBe(404)
    expect((await send(request, bob, { ...turn("must not append"), threadId: a.threadId })).status()).toBe(404)
  })

  test("transport retry is deduplicated and same key cannot change the request", async ({ request }) => {
    const initial = turn("idempotency payload")
    const key = randomUUID()
    const responses = await Promise.all([send(request, alice, initial, key), send(request, alice, initial, key)])
    expect(responses.map(response => response.headers()["content-type"]).filter(type => type.includes("text/event-stream"))).toHaveLength(1)
    const duplicateResponse = responses.find(response => !response.headers()["content-type"].includes("text/event-stream"))!
    expect(duplicateResponse.ok()).toBeTruthy()
    expect(await duplicateResponse.json()).toMatchObject({ runId: initial.runId, messageId: initial.messages[0].id })
    const changed = { ...initial, messages: [{ ...initial.messages[0], content: "changed payload" }] }
    expect((await send(request, alice, changed, key)).status()).toBe(409)
  })

  test("explicit retry uses a new run and retains the original message", async ({ request }) => {
    const initial = turn("[[FAIL_ONCE]] 本轮失败恢复验证")
    const first = await events(await send(request, alice, initial))
    expect(first.filter(event => event.type === "RUN_ERROR")).toHaveLength(1)
    expect(await (await status(request, alice, initial.runId)).json()).toMatchObject({
      status:"failed", retryable:true, messageId:initial.messages[0].id,
    })
    const candidates = Array.from({ length:2 }, () => ({
      ...initial, runId:randomUUID(),
      forwardedProps:{ ...initial.forwardedProps, retryOfRunId:initial.runId },
    }))
    const attempts = await Promise.all(candidates.map(candidate => send(request, alice, candidate)))
    const winners = attempts.filter(response => response.headers()["content-type"].includes("text/event-stream"))
    expect(winners).toHaveLength(1)
    const second = await events(winners[0])
    const done = second.filter(event => event.type === "RUN_FINISHED")
    expect(done).toHaveLength(1)
    const winningRunId = String(done[0].runId)
    expect(candidates.map(candidate => candidate.runId)).toContain(winningRunId)
    const duplicate = attempts.find(response => response !== winners[0])!
    if (duplicate.status() !== 409) {
      expect(duplicate.ok()).toBeTruthy()
      expect(await duplicate.json()).toMatchObject({ runId:winningRunId })
    }
    expect(await (await status(request, alice, winningRunId)).json()).toMatchObject({
      status:"completed", runId:winningRunId, messageId:initial.messages[0].id,
    })
    expect(await (await status(request, alice, initial.runId)).json()).toMatchObject({ status:"failed" })
  })

  test("local Agno read-only tool has one public result for its tool call", async ({ request }) => {
    const input = turn("[[TOOL]] 验证只读检查")
    const trace = await events(await send(request, alice, input))
    const started = trace.filter(evt => evt.type === "TOOL_CALL_START")
    const completed = trace.filter(evt => evt.type === "TOOL_CALL_RESULT")
    expect(started).toHaveLength(1)
    expect(completed).toHaveLength(1)
    expect(completed[0]).toMatchObject({
      toolCallId:started[0].toolCallId, content:"已完成只读检查。",
    })
    expect(trace.some(evt => evt.type === "TOOL_CALL_ARGS")).toBe(false)
    expect(trace.filter(evt => evt.type === "RUN_FINISHED")).toHaveLength(1)
    expect(await (await status(request, alice, input.runId)).json()).toMatchObject({ status:"completed" })
  })

  test("browser publishes only the safe completed tool status", async ({ context }) => {
    const page = await openChat(context)
    const input = page.getByRole("textbox", { name:"消息输入框" })
    await input.fill("[[TOOL]] 看知识卡工具的安全展示")
    await input.press("Enter")
    await expect(page.getByText("Ran 知识卡检查", { exact:true })).toBeVisible({ timeout:20000 })
    await expect(page.getByText("Running 知识卡检查", { exact:true })).toHaveCount(0)
    await expect(page.getByText(/card_ready|card_check/)).toHaveCount(0)
  })

  test("browser recovers a genuinely committed result after truncated transport without resending", async ({ context }) => {
    const page = await openChat(context)
    let sends = 0
    let recoveryReads = 0
    await page.route(url => url.pathname.startsWith("/agui/runs/"), route => {
      recoveryReads += 1
      // Model a transient failed automatic reconciliation. User can then query the real committed status.
      if (recoveryReads === 1) return route.fulfill({ status:503, json:{ detail:"temporary test transport failure" } })
      return route.continue()
    })
    let collected: Array<Record<string, unknown>> = []
    await page.route(url => url.pathname === "/agui/agent", async route => {
      if (route.request().method() !== "POST") return route.continue()
      sends += 1
      const upstreamResponse = await route.fetch()
      expect(upstreamResponse.headers()["content-type"]).toContain("text/event-stream")
      collected = (await upstreamResponse.text()).split(/\r?\n/).filter(line => line.startsWith("data: "))
        .map(line => JSON.parse(line.slice(6)) as Record<string, unknown>)
      expect(collected.some(evt => evt.type === "RUN_FINISHED")).toBe(true)
      const early = collected.filter(evt => evt.type === "RUN_STARTED" || evt.type === "TEXT_MESSAGE_START")
      await route.fulfill({
        status:200,
        contentType:"text/event-stream",
        body:early.map(evt => "data: " + JSON.stringify(evt) + "\n\n").join(""),
      })
    })
    const input = page.getByRole("textbox", { name:"消息输入框" })
    await input.fill("查询后找回服务端已提交的回答")
    await input.press("Enter")
    const getStatus = page.getByRole("button", { name:"查询状态" })
    await expect(getStatus).toBeVisible({ timeout:20000 })
    expect(sends).toBe(1)
    await expect.poll(() => recoveryReads).toBe(1)
    const receivedStatus = page.waitForResponse(response => new URL(response.url()).pathname.startsWith("/agui/runs/") && response.ok())
    await getStatus.click()
    const confirmed = await (await receivedStatus).json() as { status:string; content:string }
    expect(confirmed.status).toBe("completed")
    expect(confirmed.content).toBeTruthy()
    await expect(page.getByText(confirmed.content.trim(), { exact:true })).toBeVisible()
    await expect(getStatus).toHaveCount(0)
    expect(sends).toBe(1)
  })

  test("browser official send/retry keep a single user bubble", async ({ context }) => {
    const page = await openChat(context)
    const input = page.getByRole("textbox", { name: "消息输入框" })
    const question = "[[FAIL_ONCE]] 此消息重试后只能有一个气泡"
    await input.fill(question)
    const firstRequest = page.waitForRequest(req => new URL(req.url()).pathname === "/agui/agent" && req.method() === "POST")
    await input.press("Enter")
    const firstBody = (await firstRequest).postDataJSON() as Turn
    const retry = page.getByRole("button", { name: "重试此消息" })
    await expect(retry).toBeVisible({ timeout:20000 })
    const retryRequest = page.waitForRequest(req => new URL(req.url()).pathname === "/agui/agent" && req.method() === "POST")
    await retry.click()
    const retryBody = (await retryRequest).postDataJSON() as Turn
    expect(retryBody.forwardedProps.retryOfRunId).toBe(firstBody.runId)
    expect(retryBody.runId).not.toBe(firstBody.runId)
    expect(retryBody.messages[0].id).toBe(firstBody.messages[0].id)
    await expect(page.getByText(question, { exact:true })).toHaveCount(1)
    await expect(retry).toHaveCount(0)
    await expect(page.getByRole("button", {name:"发送消息"})).toBeVisible()
  })
})
