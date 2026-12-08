/**
 * 演示 @ag-ui/client 的 HttpAgent 怎么用：真走一遍 HTTP + SSE。
 *
 *   npm run agui:http -- plan
 *
 * 脚本自己起一个假 AG-UI 服务（POST /agent → SSE 流），然后用官方 HttpAgent 去连。
 * 真实后端只要地址对得上，把 url 换掉即可，剩下的代码不用动。
 */
import { createServer, type ServerResponse } from "node:http"

import { HttpAgent, type AgentSubscriber } from "@ag-ui/client"

import { scenarioIdsFor, scenarioToEvents } from "@/lib/agui/fixtures"
import { createAguiReducer } from "@/lib/agui/reducer"
import type { AguiEvent } from "@/lib/agui/types"
import type { ScenarioId } from "@/lib/ai-scenarios"

/** 把事件按 SSE 格式写出去，每条之间留一点间隔，模拟真实流式 */
function streamEvents(
  res: ServerResponse,
  events: AguiEvent[],
  intervalMs = 8
) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  })
  // 不 flush 的话，头部会一直缓冲到第一次 write
  res.flushHeaders()

  let index = 0
  const timer = setInterval(() => {
    if (index >= events.length) {
      clearInterval(timer)
      res.end()
      return
    }
    res.write(`data: ${JSON.stringify(events[index])}\n\n`)
    index += 1
  }, intervalMs)

  res.on("close", () => clearInterval(timer))
}

function startFakeAguiServer(scenarioId: ScenarioId) {
  const server = createServer((req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405).end()
      return
    }

    let body = ""
    req.on("data", (chunk) => {
      body += String(chunk)
    })
    req.on("end", () => {
      // HttpAgent 会自己生成 threadId / runId 并发过来，
      // 服务端必须沿用它们，否则 RUN_STARTED 会被一致性校验拦下。
      const input = JSON.parse(body || "{}") as {
        threadId?: string
        runId?: string
      }

      const events = scenarioToEvents(scenarioId).map((event) =>
        event.type === "RUN_STARTED" || event.type === "RUN_FINISHED"
          ? {
              ...event,
              threadId: input.threadId ?? scenarioIdsFor(scenarioId).threadId,
              runId: input.runId ?? scenarioIdsFor(scenarioId).runId,
            }
          : event
      )

      streamEvents(res, events)
    })
  })

  return new Promise<{ url: string; close: () => void }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      const port = typeof address === "object" && address ? address.port : 0
      resolve({
        url: `http://127.0.0.1:${port}/agent`,
        close: () => server.close(),
      })
    })
  })
}

async function main() {
  const scenarioId = (process.argv[2] as ScenarioId) ?? "plan"
  const { url, close } = await startFakeAguiServer(scenarioId)

  // ① 建 agent：换成自己的后端就是改这一个 url
  const agent = new HttpAgent({ url })

  // ② 订阅：每个事件到达都会回调，这里既计数也喂给我们自己的 reducer
  const received: AguiEvent[] = []
  const reducer = createAguiReducer()

  const subscriber: AgentSubscriber = {
    onEvent({ event }) {
      const agui = event as unknown as AguiEvent
      received.push(agui)
      reducer.push(agui)
    },
  }

  agent.addMessage({
    id: "user-1",
    role: "user",
    content: "这个功能怎么做的？",
  })

  // ③ 跑一次：runAgent 负责 POST + 解析 SSE + 应用事件到 agent.messages / agent.state
  await agent.runAgent({}, subscriber)
  close()

  const snapshot = reducer.snapshot()
  const assistant = agent.messages.findLast(
    (message) => message.role === "assistant"
  )
  const agentText =
    typeof assistant?.content === "string" ? assistant.content : ""

  console.log(`\n场景 ${scenarioId}`)
  console.log(`服务端 ${url}`)
  console.log(`收到事件 ${received.length} 个`)
  console.log(`client 拼出的正文 ${agentText.length} 字`)
  console.log(`我们 reducer 还原的 parts ${snapshot.parts.length} 个`)
  console.log(`正文一致 ${agentText === snapshot.content ? "✓" : "✗"}`)
  console.log(`agent.state 键 ${Object.keys(agent.state ?? {}).join(", ") || "（空）"}\n`)
}

await main()
