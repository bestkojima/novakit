import {
  AI_SCENARIOS,
  getAiScenario,
  type ScenarioId,
} from "@/lib/ai-scenarios"
import type { AiPart } from "@/lib/ai-types"
import { chunkText, toAguiEvents, type AguiIds } from "./mapper"
import type { AguiEvent } from "./types"

export const AGUI_THREAD_ID = "thread_scenarios"

/** 纯前端交互组件，不进 parts */
export const UI_ONLY_TYPES: ReadonlySet<AiPart["type"]> = new Set([
  "model-selector",
  "prompt-input",
])

export function scenarioIds(): ScenarioId[] {
  return AI_SCENARIOS.map((scenario) => scenario.id)
}

export function scenarioIdsFor(id: ScenarioId): AguiIds {
  return {
    threadId: AGUI_THREAD_ID,
    runId: `run_${id}`,
    messageId: `msg_${id}`,
  }
}

/**
 * 把一个场景编译成完整的 AG-UI 事件流。
 *
 * 顺序与 mock provider 保持一致：先结构化 part，再正文，最后追问问句。
 * 正文取 `providerReply`，因为场景里的 text part 在真实流里会被并进正文。
 */
export function scenarioToEvents(id: ScenarioId): AguiEvent[] {
  const scenario = getAiScenario(id)
  if (!scenario) throw new Error(`未知场景：${id}`)

  const ids = scenarioIdsFor(id)
  const events: AguiEvent[] = [
    { type: "RUN_STARTED", threadId: ids.threadId, runId: ids.runId },
  ]

  const structural = scenario.assistantParts.filter(
    (part) => part.type !== "text"
  )
  const leading = structural.filter((part) => part.type !== "suggestion")
  const trailing = structural.filter((part) => part.type === "suggestion")

  leading.forEach((part, index) => {
    events.push(...toAguiEvents(part, ids, index))
  })

  events.push({
    type: "TEXT_MESSAGE_START",
    messageId: ids.messageId,
    role: "assistant",
  })
  for (const delta of chunkText(scenario.providerReply)) {
    events.push({
      type: "TEXT_MESSAGE_CONTENT",
      messageId: ids.messageId,
      delta,
    })
  }
  events.push({ type: "TEXT_MESSAGE_END", messageId: ids.messageId })

  trailing.forEach((part, index) => {
    events.push(...toAguiEvents(part, ids, 100 + index))
  })

  events.push({
    type: "RUN_FINISHED",
    threadId: ids.threadId,
    runId: ids.runId,
  })

  return events
}

export function scenarioStreams(): Record<string, AguiEvent[]> {
  const streams: Record<string, AguiEvent[]> = {}
  for (const scenario of AI_SCENARIOS) {
    streams[scenario.id] = scenarioToEvents(scenario.id)
  }
  return streams
}

/** 断言用：事件流应该还原出的 part 列表 */
export function expectedParts(id: ScenarioId): AiPart[] {
  const scenario = getAiScenario(id)
  if (!scenario) throw new Error(`未知场景：${id}`)
  const parts = scenario.assistantParts.filter((part) => part.type !== "text")
  const leading = parts
    .filter((part) => part.type !== "suggestion")
    .map((part, index) => part.type === "tool"
      ? { ...part, id: `call_${scenarioIdsFor(id).messageId}_${index}` }
      : part)
    .filter((part) => !UI_ONLY_TYPES.has(part.type))
  return [...leading, ...parts.filter((part) => part.type === "suggestion")]
}

/** 断言用：应该落到 uiParts 而不是 parts 的组件 */
export function expectedUiParts(id: ScenarioId): AiPart[] {
  const scenario = getAiScenario(id)
  if (!scenario) throw new Error(`未知场景：${id}`)
  return scenario.assistantParts.filter((part) => UI_ONLY_TYPES.has(part.type))
}
