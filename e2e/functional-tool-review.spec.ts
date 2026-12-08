import { expect, test } from "@playwright/test"

const encode = (event: object) => "data: " + JSON.stringify(event) + "\n\n"
const start = { type: "TOOL_CALL_START", toolCallId: "check", toolCallName: "functional_check" }
const end = { type: "TOOL_CALL_END", toolCallId: "check" }
const result = { type: "TOOL_CALL_RESULT", toolCallId: "check", messageId: "res", role: "tool", content: "result verified" }

for (const mode of ["eof", "run-error", "no-result", "result"] as const) {
  test(`AG-UI tool ends accurately: ${mode}`, async ({ page }) => {
    await page.route(url => url.pathname === "/agui/tool-review", async route => {
      const { threadId, runId } = route.request().postDataJSON()
      const tail = mode === "eof" ? [] : mode === "run-error"
        ? [{ type:"RUN_ERROR", message:"upstream error", threadId, runId }]
        : [...(mode === "result" ? [result] : []), { type:"RUN_FINISHED", threadId, runId }]
      await route.fulfill({contentType:"text/event-stream", body:[start, end, ...tail].map(encode).join("") })
    })
    await page.goto("/?agui=sse&url=/agui/tool-review")
    const input = page.getByLabel("消息输入框")
    await input.fill("验证工具")
    await input.press("Enter")
    await expect(page.getByRole("button", {name:"发送消息"})).toBeVisible()
    await expect(page.getByText(/functional_check/)).toBeVisible()
    if (mode === "eof") await expect(page.getByText(/连接提前中断/)).toBeVisible()
    if (mode === "run-error") await expect(page.getByText(/upstream error/)).toBeVisible()
    if (mode === "result") {
      await expect(page.getByText("Ran functional_check")).toBeVisible()
      await expect(page.getByText("result verified")).toBeVisible()
    } else {
      await expect(page.getByText("Ran functional_check")).toHaveCount(0)
      await expect(page.getByText("Interrupted functional_check", {exact:true})).toBeVisible()
    }
    await expect(page.getByText("Running functional_check", {exact:true})).toHaveCount(0, {timeout:1500})
  })
}

test("AG-UI tool stops while bytes are still streaming", async ({page}) => {
  await page.addInitScript(({frame}) => {
    const realFetch = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      if (new URL(String(input), location.href).pathname !== "/agui/tool-review") return realFetch(input, init)
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(frame))
          init?.signal?.addEventListener("abort", () => controller.error(new DOMException("Aborted", "AbortError")), {once:true})
        },
      })
      return new Response(stream, {headers:{"Content-Type":"text/event-stream"}})
    }
  }, {frame:encode(start)})
  await page.goto("/?agui=sse&url=/agui/tool-review")
  const input = page.getByLabel("消息输入框")
  await input.fill("验证工具在流中被停止")
  await input.press("Enter")
  await expect(page.getByText("Running functional_check")).toBeVisible()
  await page.getByRole("button", {name:"停止",exact:true}).click()
  await expect(page.getByText("已停止",{exact:true})).toBeVisible()
  await expect(page.getByText(/functional_check/)).toBeVisible()
  await expect(page.getByText("Ran functional_check")).toHaveCount(0)
  await expect(page.getByText("Interrupted functional_check", {exact:true})).toBeVisible()
  await expect(page.getByText("Running functional_check",{exact:true})).toHaveCount(0,{timeout:1500})
  await input.fill("可继续")
  await expect(page.getByRole("button",{name:"发送消息"})).toBeEnabled()
})
