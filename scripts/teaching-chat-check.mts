import assert from "node:assert/strict"
import { renderToStaticMarkup } from "react-dom/server"
import { createElement } from "react"
import { parseAguiEventStream } from "@/lib/agui/sse"
import { createAguiReducer } from "@/lib/agui/reducer"
import { AguiProvider } from "@/lib/agui/provider"
import { OpenuiLesson } from "@/components/generative/openui-lesson"
import { LINEAR_SOURCE } from "@/lib/lesson-catalog"

const bytes = new TextEncoder().encode('data: {"type":"TEXT_MESSAGE_CONTENT",\r\ndata: "messageId":"a","delta":"中文"}\r\n\r\n')
const bytewise = new ReadableStream<Uint8Array>({
  start(controller) {
    for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
    controller.close()
  },
})
const parsed = []
for await (const event of parseAguiEventStream(bytewise)) parsed.push(event)
assert.deepEqual(parsed, [{ type: "TEXT_MESSAGE_CONTENT", messageId: "a", delta: "中文" }])

const reducer = createAguiReducer()
reducer.push({ type: "TOOL_CALL_START", toolCallId: "t", toolCallName: "tool" })
reducer.push({ type: "TOOL_CALL_END", toolCallId: "t" })
assert.equal(reducer.snapshot().parts[0]?.type, "tool")
assert.match(JSON.stringify(reducer.snapshot().parts[0]), /"state":"running"/)
reducer.push({ type: "TOOL_CALL_RESULT", toolCallId: "t", messageId: "m", content: "result", role: "tool" })
assert.match(JSON.stringify(reducer.snapshot().parts[0]), /"state":"done"/)
assert.deepEqual(reducer.push({ type: "CUSTOM", name: "novakit.openui", value: null }), [])
assert.deepEqual(reducer.push({ type: "CUSTOM", name: "novakit.openui", value: { type: "openui", source: "x".repeat(4097) } }), [])
assert.equal(reducer.push({ type: "CUSTOM", name: "novakit.openui", value: { type: "openui", source: LINEAR_SOURCE } }).length, 1)

const provider = new AguiProvider({ url: "/agui/test", threadId: "initial" })
const requests: Array<{threadId: string; runId: string}> = []
let mode: "eof" | "finished" | "error" = "eof"
const oldFetch = globalThis.fetch
globalThis.fetch = async (_url, options) => {
  const request = JSON.parse(String(options?.body))
  requests.push(request)
  assert.equal(options?.redirect, "error")
  const event = {type:"TEXT_MESSAGE_CONTENT", messageId:"m", delta: "回复"}
  const terminal = mode === "finished"
    ? {type:"RUN_FINISHED", threadId:request.threadId, runId:request.runId}
    : mode === "error" ? {type:"RUN_ERROR", message:"模拟协议错误"} : null
  return new Response([event, terminal].filter(Boolean).map(x => "data: " + JSON.stringify(x) + "\n\n").join(""))
}
async function collect() {
  const out = []
  for await (const event of provider.streamChat({ messages: [], model: "gpt-5.1-codex" })) out.push(event)
  return out
}
try {
  await assert.rejects(collect, /连接提前中断/)
  mode = "error"; await assert.rejects(collect, /模拟协议错误/)
  mode = "finished"; assert.equal((await collect()).length, 1)
  assert.equal(new Set(requests.map(x => x.threadId)).size, 1)
  assert.equal(new Set(requests.map(x => x.runId)).size, 3)
  provider.resetThread("next"); await collect()
  assert.equal(requests.at(-1)?.threadId, "next")
} finally { globalThis.fetch = oldFetch }

const html = renderToStaticMarkup(createElement(OpenuiLesson, {source: LINEAR_SOURCE}))
assert.match(html, /一次函数：从两点还原直线/)
assert.match(html, /斜率 k/)
assert.match(html, /检查答案/)
assert.match(html, /moe\.gov\.cn/)
const invalid = renderToStaticMarkup(createElement(OpenuiLesson, {source: 'root = LinearExplorer("小数边界", 2.5, 0)'}))
assert.match(invalid, /参数超出图示范围/)
console.log("PASS: SSE byte split, tool lifecycle, OpenUI event limits, terminal/error/recovery, thread IDs, official renderer and parameter limits")
