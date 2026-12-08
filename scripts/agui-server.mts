/**
 * 一个真的 AG-UI 后端：POST 进来 RunAgentInput，SSE 吐出来事件流。
 *
 *   npm run agui:server        # 监听 http://127.0.0.1:8789/agent
 *   PORT=9000 npm run agui:server
 *
 * 前端配上 VITE_AGUI_URL=/agui/agent 就会走这条链路（vite proxy 指到这里）。
 *
 * 这个脚本只负责「协议」这一层：它不接真模型，而是按用户最后一句话挑一个内置场景，
 * 编译成 AG-UI 事件流。换成真模型时，把 `buildEvents()` 换成
 * 「LLM → 事件」的转换即可，传输层、前端一行都不用改。
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"

import { AI_SCENARIOS, type AiScenario, type ScenarioId } from "@/lib/ai-scenarios"
import { scenarioIdsFor, scenarioToEvents } from "@/lib/agui/fixtures"
import type { AguiEvent } from "@/lib/agui/types"

const PORT = Number(process.env.PORT ?? 8789)
const HOST = process.env.HOST ?? "127.0.0.1"

/** 一条一条写出去的间隔：太小浏览器会合并渲染，太大又不像流式 */
const EVENT_INTERVAL_MS = 12
/** 心跳，防止中间层把空闲连接掐掉 */
const HEARTBEAT_MS = 15_000

type RunAgentInput = {
  threadId?: string
  runId?: string
  messages?: { id?: string; role?: string; content?: unknown }[]
  forwardedProps?: { scenario?: string; model?: string }
}

function writeSse(res: ServerResponse, event: AguiEvent, seq: number) {
  // id: 是 SSE 原生字段，客户端重连时可用 Last-Event-ID 从下一条接着收
  res.write(`id: ${seq}\n`)
  res.write(`data: ${JSON.stringify(event)}\n\n`)
}

function streamEvents(
  req: IncomingMessage,
  res: ServerResponse,
  events: AguiEvent[]
) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    // no-transform：禁止中间层压缩，否则「流式」会被攒成一坨
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
    "Access-Control-Allow-Origin": "*",
  })
  // 不 flush 的话，响应头会一直缓冲到第一次 write
  res.flushHeaders()

  // 断线续传：客户端说「我收到第 N 条了」，从 N+1 开始发
  const lastId = Number(req.headers["last-event-id"] ?? 0)
  let cursor = Number.isFinite(lastId) && lastId > 0 ? lastId : 0

  let timer: NodeJS.Timeout | null = null
  let heartbeat: NodeJS.Timeout | null = null

  const cleanup = () => {
    if (timer) clearInterval(timer)
    if (heartbeat) clearInterval(heartbeat)
    timer = null
    heartbeat = null
  }

  timer = setInterval(() => {
    if (cursor >= events.length) {
      cleanup()
      res.write("data: [DONE]\n\n")
      res.end()
      return
    }
    writeSse(res, events[cursor], cursor + 1)
    cursor += 1
  }, EVENT_INTERVAL_MS)

  heartbeat = setInterval(() => {
    // 注释行，客户端会忽略；作用只是让连接不空闲
    if (!res.writableEnded) res.write(": ping\n\n")
  }, HEARTBEAT_MS)

  // 客户端 abort / 关标签页 → 立刻停，别继续算
  res.on("close", cleanup)
  req.on("aborted", cleanup)
}

/** 中文按二字滑窗、英文按词切片，用来算「这句话更像哪个场景」 */
function tokens(text: string): string[] {
  const lower = text.toLowerCase()
  const set = new Set<string>()

  for (const word of lower.match(/[a-z0-9]{2,}/g) ?? []) set.add(word)

  const cjk = lower.replace(/[^\u4e00-\u9fa5]/g, "")
  for (let i = 0; i + 2 <= cjk.length; i += 1) set.add(cjk.slice(i, i + 2))

  return [...set]
}

function scoreAgainst(text: string, scenario: AiScenario): number {
  const haystack = `${scenario.title}${scenario.preview}${scenario.userPrompt}${scenario.providerReply}`.toLowerCase()
  let score = 0
  for (const token of tokens(text)) {
    if (haystack.includes(token)) score += token.length
  }
  return score
}

function pickScenario(input: RunAgentInput): ScenarioId {
  const override = input.forwardedProps?.scenario
  if (override && AI_SCENARIOS.some((scenario) => scenario.id === override)) {
    return override as ScenarioId
  }

  const lastUser = [...(input.messages ?? [])]
    .reverse()
    .find((message) => message.role === "user")
  const text = typeof lastUser?.content === "string" ? lastUser.content : ""

  let best = AI_SCENARIOS[0]
  let bestScore = -1
  for (const scenario of AI_SCENARIOS) {
    const score = scoreAgainst(text, scenario)
    if (score > bestScore) {
      best = scenario
      bestScore = score
    }
  }

  // 一句话都没命中：退回最通用的「计划」场景，而不是随机
  if (bestScore <= 0) {
    const fallback = AI_SCENARIOS.find((scenario) => scenario.id === "plan")
    return (fallback ?? AI_SCENARIOS[0]).id
  }

  return best.id
}

function buildEvents(input: RunAgentInput): AguiEvent[] {
  const scenarioId = pickScenario(input)
  const ids = scenarioIdsFor(scenarioId)
  const threadId = input.threadId ?? ids.threadId
  const runId = input.runId ?? ids.runId

  // 服务端必须沿用客户端给的 threadId / runId：
  // 用官方 HttpAgent 时，RUN_STARTED 不一致会直接抛错。
  return scenarioToEvents(scenarioId).map((event) =>
    event.type === "RUN_STARTED" || event.type === "RUN_FINISHED"
      ? { ...event, threadId, runId }
      : event
  )
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = ""
    req.on("data", (chunk) => {
      body += String(chunk)
      // 简单上限，防止误用把内存打满
      if (body.length > 4 * 1024 * 1024) {
        reject(new Error("请求体过大"))
        req.destroy()
      }
    })
    req.on("end", () => resolve(body))
    req.on("error", reject)
  })
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? HOST}`)

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Last-Event-ID",
      "Access-Control-Max-Age": "86400",
    })
    res.end()
    return
  }

  if (req.method === "GET" && url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ ok: true, scenarios: AI_SCENARIOS.length }))
    return
  }

  if (req.method !== "POST" || url.pathname !== "/agent") {
    res.writeHead(404, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ error: "只有 POST /agent 可用" }))
    return
  }

  void readBody(req)
    .then((raw) => {
      let input: RunAgentInput = {}
      try {
        input = JSON.parse(raw || "{}") as RunAgentInput
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ error: "请求体不是合法 JSON" }))
        return
      }
      streamEvents(req, res, buildEvents(input))
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "未知错误"
      if (!res.headersSent) {
        res.writeHead(400, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ error: message }))
      }
    })
})

server.listen(PORT, HOST, () => {
  console.log(`AG-UI 后端已启动：http://${HOST}:${PORT}/agent`)
  console.log(`健康检查：http://${HOST}:${PORT}/health`)
  console.log(`前端：VITE_AGUI_URL=/agui/agent（vite proxy 指到这里）`)
})
