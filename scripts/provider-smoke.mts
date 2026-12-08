/**
 * 不需要任何 API Key，就能验证 OpenAI 兼容 provider 是否解析正确。
 *
 *   npm run provider:smoke
 *
 * 做法：起一个本地假 OpenAI 服务（SSE，逐块吐 delta），然后用真正的
 * OpenAICompatibleProvider 去请求它，最后断言「正文」「思考过程」「请求参数」三件事。
 */
import { createServer } from "node:http"

import type { StreamEvent } from "@/lib/mock-model-provider"
import { OpenAICompatibleProvider } from "@/lib/openai-provider"

const EXPECTED_TEXT = "你好，世界。"
const EXPECTED_REASONING = "先确认一下问题，再组织语言。"

const CHUNKS = [
  { choices: [{ delta: { reasoning_content: "先确认一下问题，" } }] },
  { choices: [{ delta: { reasoning_content: "再组织语言。" } }] },
  { choices: [{ delta: { content: "你好" } }] },
  { choices: [{ delta: { content: "，世界。" } }] },
  { choices: [{ delta: {}, finish_reason: "stop" }] },
]

type Received = { body: string; authorization: string }

function startFakeServer(received: Received) {
  const server = createServer((req, res) => {
    if (req.method !== "POST" || !req.url?.includes("/chat/completions")) {
      res.writeHead(404)
      res.end()
      return
    }

    received.authorization = req.headers.authorization ?? ""

    let body = ""
    req.on("data", (chunk) => {
      body += String(chunk)
    })
    req.on("end", () => {
      received.body = body
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      })
      // 没有这一句，头部会一直缓冲到第一次 write —— 客户端只能等到超时
      res.flushHeaders()

      let index = 0
      const timer = setInterval(() => {
        if (index >= CHUNKS.length) {
          clearInterval(timer)
          res.write("data: [DONE]\n\n")
          res.end()
          return
        }
        res.write(`data: ${JSON.stringify(CHUNKS[index])}\n\n`)
        index += 1
      }, 15)

      res.on("close", () => clearInterval(timer))
    })
  })

  return new Promise<{ port: number; close: () => void }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      const port = typeof address === "object" && address ? address.port : 0
      resolve({ port, close: () => server.close() })
    })
  })
}

async function main() {
  const received: Received = { body: "", authorization: "" }
  const { port, close } = await startFakeServer(received)

  const provider = new OpenAICompatibleProvider({
    baseUrl: `http://127.0.0.1:${port}/v1`,
    apiKey: "test-key",
    model: "",
  })

  const events: StreamEvent[] = []
  for await (const event of provider.streamChat({
    messages: [{ role: "user", content: "hi" }],
    model: "nova-2.0",
    reasoningEffort: "medium",
  })) {
    events.push(event)
  }

  close()

  const text = events
    .filter((event) => event.type === "text-delta")
    .map((event) => (event.type === "text-delta" ? event.delta : ""))
    .join("")

  const reasoning = events
    .map((event) => (event.type === "part" ? event.part : null))
    .find((part) => part?.type === "reasoning")

  const payload = JSON.parse(received.body) as {
    model?: string
    stream?: boolean
    reasoning_effort?: string
  }
  const endpointOk = received.authorization === "Bearer test-key"

  const checks: { name: string; ok: boolean; detail: string }[] = [
    { name: "正文拼接", ok: text === EXPECTED_TEXT, detail: JSON.stringify(text) },
    {
      name: "思考卡片",
      ok:
        reasoning?.type === "reasoning" &&
        reasoning.text === EXPECTED_REASONING &&
        (reasoning.durationMs ?? 0) > 0,
      detail:
        reasoning?.type === "reasoning"
          ? `${reasoning.text} · ${reasoning.durationMs}ms`
          : "缺失",
    },
    {
      name: "请求参数",
      ok:
        payload.model === "nova-2.0" &&
        payload.stream === true &&
        payload.reasoning_effort === "medium",
      detail: JSON.stringify(payload),
    },
    { name: "鉴权头", ok: endpointOk, detail: received.authorization },
  ]

  console.log()
  for (const check of checks) {
    console.log(`${check.ok ? " ✓ " : " ✗ "}${check.name.padEnd(10)}${check.detail}`)
  }

  const failed = checks.filter((check) => !check.ok).length
  console.log(`\n${checks.length - failed}/${checks.length} 通过\n`)
  if (failed > 0) process.exitCode = 1
}

await main()
