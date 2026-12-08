/**
 * AG-UI 事件流的离线回放与自检。
 *
 *   npm run agui:replay -- plan          打印某个场景的事件流
 *   npm run agui:replay -- --check       21 个场景全量断言
 *   npm run agui:replay -- --sse 3001    起假 SSE 服务，供 HttpAgent 直连
 */
import { createServer } from "node:http"
import {
  expectedParts,
  expectedUiParts,
  scenarioIds,
  scenarioToEvents,
} from "@/lib/agui/fixtures"
import { createAguiReducer } from "@/lib/agui/reducer"
import { OPENUI_EVENT } from "@/lib/lesson-catalog"
import type { AguiEvent } from "@/lib/agui/types"
import { getAiScenario, type ScenarioId } from "@/lib/ai-scenarios"

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== typeof b || a === null || b === null) return false
  if (typeof a !== "object") return false

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false
    }
    return a.every((item, index) => deepEqual(item, b[index]))
  }

  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left)
  if (keys.length !== Object.keys(right).length) return false
  return keys.every((key) => deepEqual(left[key], right[key]))
}

function printEvents(id: ScenarioId) {
  const events = scenarioToEvents(id)
  console.log(`\n场景 ${id} · ${events.length} 个事件\n`)
  events.forEach((event, index) => {
    console.log(
      `${String(index + 1).padStart(3, "0")} ${describe(event).padEnd(58)}`
    )
  })
  console.log()
}

function describe(event: AguiEvent): string {
  switch (event.type) {
    case "TEXT_MESSAGE_CONTENT":
      return `TEXT_MESSAGE_CONTENT  "${event.delta.replace(/\n/g, "⏎")}"`
    case "CUSTOM":
      return `CUSTOM  name=${event.name}`
    case "STATE_DELTA":
      return `STATE_DELTA  ${event.delta
        .map((op) => (op.op === "remove" ? op.path : `${op.path} = ${String(op.value)}`))
        .join(", ")}`
    case "STATE_SNAPSHOT":
      return `STATE_SNAPSHOT  keys=${Object.keys(event.snapshot).join(",")}`
    case "TOOL_CALL_START":
      return `TOOL_CALL_START  ${event.toolCallName} (${event.toolCallId})`
    case "TOOL_CALL_ARGS":
      return `TOOL_CALL_ARGS  ${event.delta.slice(0, 40)}`
    case "REASONING_MESSAGE_CONTENT":
      return `REASONING_MESSAGE_CONTENT  "${event.delta.replace(/\n/g, "⏎")}"`
    default:
      return event.type
  }
}

type CheckResult = {
  id: string
  events: number
  paired: boolean
  rounded: boolean
  custom: boolean
  failures: string[]
}

function checkScenario(id: ScenarioId): CheckResult {
  const events = scenarioToEvents(id)
  const failures: string[] = []

  const first = events[0]
  const last = events[events.length - 1]
  if (first?.type !== "RUN_STARTED") failures.push("缺少 RUN_STARTED")
  if (last?.type !== "RUN_FINISHED") failures.push("缺少 RUN_FINISHED")

  const counts = new Map<string, number>()
  const ids = new Set<string>()
  for (const event of events) {
    counts.set(event.type, (counts.get(event.type) ?? 0) + 1)
    if ("threadId" in event) ids.add(`${event.threadId}/${event.runId}`)
    if (event.type === "CUSTOM" && !KNOWN_CUSTOM.has(event.name)) {
      failures.push(`未知 CUSTOM：${event.name}`)
    }
  }

  const paired =
    counts.get("TEXT_MESSAGE_START") === counts.get("TEXT_MESSAGE_END") &&
    counts.get("TOOL_CALL_START") === counts.get("TOOL_CALL_END") &&
    counts.get("REASONING_START") === counts.get("REASONING_END") &&
    counts.get("REASONING_MESSAGE_START") ===
      counts.get("REASONING_MESSAGE_END")
  if (!paired) failures.push("START/END 不成对")
  if (ids.size !== 1) failures.push(`run 标识不一致：${[...ids].join(" | ")}`)

  const reducer = createAguiReducer()
  for (const event of events) reducer.push(event)
  const snapshot = reducer.snapshot()

  const scenario = getAiScenario(id)
  const partsOk = deepEqual(snapshot.parts, expectedParts(id))
  const uiOk = deepEqual(snapshot.uiParts, expectedUiParts(id))
  const textOk = snapshot.content === scenario?.providerReply
  if (!partsOk) failures.push("part 往返不一致")
  if (!uiOk) failures.push("UI 组件往返不一致")
  if (!textOk) failures.push("正文往返不一致")

  return {
    id,
    events: events.length,
    paired,
    rounded: partsOk && uiOk && textOk,
    custom: !failures.some((item) => item.startsWith("未知")),
    failures,
  }
}

const KNOWN_CUSTOM = new Set<string>([
  OPENUI_EVENT,
  "text",
  "reasoning",
  "chain-of-thought",
  "plan",
  "task",
  "tool",
  "confirmation",
  "terminal",
  "stack-trace",
  "test-results",
  "subagent",
  "context",
  "sources",
  "inline-citation",
  "file-tree",
  "queue",
  "checkpoint",
  "suggestion",
  "model-selector",
  "prompt-input",
  "tool.state",
  "reasoning.duration",
])

function runCheck(): number {
  const results = scenarioIds().map(checkScenario)
  console.log(
    `\n${"场景".padEnd(18)}${"事件".padStart(5)}  配对  往返  CUSTOM  结果\n${"-".repeat(58)}`
  )
  for (const result of results) {
    console.log(
      `${result.id.padEnd(18)}${String(result.events).padStart(5)}` +
        `   ${mark(result.paired)}    ${mark(result.rounded)}    ${mark(result.custom)}    ` +
        (result.failures.length ? `FAIL · ${result.failures.join("; ")}` : "PASS")
    )
  }

  const failed = results.filter((result) => result.failures.length > 0)
  console.log(
    `\n${results.length - failed.length}/${results.length} 通过 · 共 ${results.reduce(
      (total, result) => total + result.events,
      0
    )} 个事件\n`
  )
  return failed.length === 0 ? 0 : 1
}

function mark(ok: boolean) {
  return ok ? " ✓ " : " ✗ "
}

function startSse(port: number) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost")
    const prefix = "/scenarios/"
    if (!url.pathname.startsWith(prefix)) {
      res.writeHead(404, { "Content-Type": "text/plain" })
      res.end("用法：GET /scenarios/:id")
      return
    }

    const id = url.pathname.slice(prefix.length) as ScenarioId
    let events: AguiEvent[]
    try {
      events = scenarioToEvents(id)
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain" })
      res.end(`未知场景：${id}`)
      return
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
    })

    let index = 0
    const timer = setInterval(() => {
      const event = events[index]
      index += 1
      if (!event) {
        clearInterval(timer)
        res.end()
        return
      }
      res.write(`data: ${JSON.stringify(event)}\n\n`)
    }, 30)

    req.on("close", () => clearInterval(timer))
  })

  server.listen(port, () => {
    console.log(`\n假 SSE 已启动：http://localhost:${port}/scenarios/plan`)
    console.log(`可用场景：${scenarioIds().join(", ")}\n`)
  })
}

const args = process.argv.slice(2)

if (args.includes("--check")) {
  process.exitCode = runCheck()
} else if (args[0] === "--sse") {
  startSse(Number(args[1] ?? 3001))
} else {
  printEvents((args[0] as ScenarioId) ?? "chat")
}
