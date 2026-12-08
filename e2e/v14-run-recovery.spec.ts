import { expect, test } from "@playwright/test"

test("断流保留局部回复，核实后才手动重试且不重复用户消息", async ({ page }) => {
  const submitted: Array<{ threadId: string; runId: string; messages: Array<{ id: string; role: string; content: string }>; forwardedProps: { retryOfRunId?: string } }> = []
  let confirmed = false
  const stream = (...events: object[]) => events.map((event, i) => `data: ${JSON.stringify({ ...event, seq: i + 1 })}\n\n`).join("")
  await page.route(url => url.pathname === "/agui/capabilities", route => route.fulfill({json:{historyMode:"server",memory:"not_configured",cancelSupported:false,resumeSupported:false}}))
  await page.route(url => url.pathname.startsWith("/agui/runs/"), route => {
    const first = submitted[0]
    return confirmed && first
      ? route.fulfill({json:{threadId:first.threadId,runId:first.runId,messageId:first.messages[0].id,status:"failed",content:"前半段",retryable:true}})
      : route.fulfill({status:404,json:{detail:{code:"NOT_FOUND"}}})
  })
  await page.route(url => url.pathname === "/agui/agent", route => {
    const input: (typeof submitted)[number] = route.request().postDataJSON()
    expect(route.request().headers()["idempotency-key"]).toBe(input.runId)
    submitted.push(input)
    const envelope = {threadId:input.threadId,runId:input.runId}
    return route.fulfill({contentType:"text/event-stream",body:stream(
      {...envelope,type:"RUN_STARTED"},
      {...envelope,type:"TEXT_MESSAGE_CONTENT",messageId:"answer",delta:submitted.length === 1 ? "前半段" : "重试完整回复"},
      ...(submitted.length === 1 ? [] : [{...envelope,type:"RUN_FINISHED"}]),
    )})
  })
  await page.goto("/?agui=sse&url=/agui/agent")
  const prompt = "检查我的上下文隔离"
  const input = page.getByLabel("消息输入框")
  await input.fill(prompt)
  await page.getByRole("button",{name:"发送消息"}).click()
  await expect(page.getByText("前半段",{exact:true})).toBeVisible()
  await expect(page.getByText(/后台状态未确认/)).toBeVisible()
  await expect(page.getByRole("button",{name:"重试此消息"})).toHaveCount(0)
  await expect(input).toHaveValue("")
  confirmed = true
  await page.getByRole("button",{name:"查询状态"}).click()
  await expect(page.getByText(/服务端确认此轮未完成/)).toBeVisible()
  await page.getByRole("button",{name:"重试此消息"}).click()
  await expect(page.getByText("重试完整回复",{exact:true})).toBeVisible()
  await expect(page.getByText(prompt,{exact:true})).toHaveCount(1)
  expect(submitted).toHaveLength(2)
  expect(submitted[1].messages).toEqual(submitted[0].messages)
  expect(submitted[1].messages).toHaveLength(1)
  expect(submitted[1].threadId).toBe(submitted[0].threadId)
  expect(submitted[1].runId).not.toBe(submitted[0].runId)
  expect(submitted[1].forwardedProps.retryOfRunId).toBe(submitted[0].runId)
})
