/**
 * 用内存里的「假 Agent」模拟一个服务端。
 *
 *   npm run agui:agent -- plan     跑单个场景
 *   npm run agui:agent -- --all    21 个场景全量
 *
 * 不开 HTTP、不写 SSE：ScenarioAgent 直接把 scenarioToEvents() 的事件交给
 * 官方 client 的 run 生命周期 —— 等于用我们自己的 mock provider 扮演服务端。
 *
 * 换成真后端时只改一行：
 *   const agent = new ScenarioAgent(id)  →  new HttpAgent({ url, headers })
 * 下面的订阅代码、状态应用、断言全都不用动。
 */
import { AbstractAgent, type AgentSubscriber } from "@ag-ui/client"
import type { BaseEvent } from "@ag-ui/core"
import { Observable } from "rxjs"

import {
  scenarioIds,
  scenarioIdsFor,
  scenarioToEvents,
} from "@/lib/agui/fixtures"
import { createAguiReducer } from "@/lib/agui/reducer"
import type { AguiEvent } from "@/lib/agui/types"
import { getAiScenario, type ScenarioId } from "@/lib/ai-scenarios"

/** 假服务端：不发网络请求，直接把事件推给订阅者 */
class ScenarioAgent extends AbstractAgent {
  private readonly scenarioId: ScenarioId

  constructor(scenarioId: ScenarioId) {
    super({
      agentId: "scenario-agent",
      description: "内存假服务端：数据来自 mock provider",
    })
    this.scenarioId = scenarioId
    // 让 RUN_STARTED 的 threadId 与 agent 自己的 threadId 对齐，避免被一致性校验拦下
    this.threadId = scenarioIdsFor(scenarioId).threadId
  }

  run(): Observable<BaseEvent> {
    return new Observable<BaseEvent>((subscriber) => {
      for (const event of scenarioToEvents(this.scenarioId)) {
        subscriber.next(event as unknown as BaseEvent)
      }
      subscriber.complete()
    })
  }
}

type Report = {
  id: string
  events: number
  parts: number
  agentText: number
  reducerText: number
  ok: boolean
}

async function runScenario(id: ScenarioId): Promise<Report> {
  const agent = new ScenarioAgent(id)
  const reducer = createAguiReducer()
  const received: AguiEvent[] = []

  const subscriber: AgentSubscriber = {
    onEvent({ event }) {
      const agui = event as unknown as AguiEvent
      received.push(agui)
      reducer.push(agui)
    },
  }

  await agent.runAgent({ runId: scenarioIdsFor(id).runId }, subscriber)

  const snapshot = reducer.snapshot()
  // 官方 client 自己按 TEXT_MESSAGE_* 事件拼出来的正文
  const assistant = agent.messages.findLast((message) => message.role === "assistant")
  const agentText =
    typeof assistant?.content === "string" ? assistant.content : ""

  const expected = getAiScenario(id)?.providerReply ?? ""

  return {
    id,
    events: received.length,
    parts: snapshot.parts.length,
    agentText: agentText.length,
    reducerText: snapshot.content.length,
    ok: agentText === snapshot.content && agentText === expected,
  }
}

async function main() {
  const args = process.argv.slice(2)
  const targets = args.includes("--all")
    ? scenarioIds()
    : [((args[0] as ScenarioId) ?? "plan") as ScenarioId]

  console.log(
    `\n${"场景".padEnd(18)}${"事件".padStart(5)}${"parts".padStart(7)}` +
      `${"client".padStart(8)}${"reducer".padStart(9)}   结果`
  )
  console.log("-".repeat(62))

  const reports: Report[] = []
  for (const id of targets) {
    try {
      const report = await runScenario(id)
      reports.push(report)
      console.log(
        `${report.id.padEnd(18)}${String(report.events).padStart(5)}` +
          `${String(report.parts).padStart(7)}` +
          `${String(report.agentText).padStart(8)}` +
          `${String(report.reducerText).padStart(9)}   ` +
          (report.ok ? "PASS" : "FAIL")
      )
    } catch (error) {
      console.log(`${id.padEnd(18)}   FAIL · ${(error as Error).message}`)
    }
  }

  const passed = reports.filter((report) => report.ok).length
  console.log(`\n${passed}/${targets.length} 通过\n`)
  if (passed !== targets.length) process.exitCode = 1
}

await main()
