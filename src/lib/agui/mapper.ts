import { OPENUI_EVENT } from "@/lib/lesson-catalog"
import type { AiPart, TaskStatus } from "@/lib/ai-types"
import { surfaceToAguiEvents } from "@/lib/surface/agui"
import type { AguiEvent, JsonPatchOp } from "./types"

/** 一次 run 的标识，贯穿整条事件流 */
export type AguiIds = {
  threadId: string
  runId: string
  messageId: string
}

type Part<T extends AiPart["type"]> = Extract<AiPart, { type: T }>

/** 正文切片的固定长度。真实后端由模型 token 决定，这里只为可复现 */
export const TEXT_CHUNK_SIZE = 12

/** 思考文本的切片长度。切片只影响事件条数，不影响还原结果 */
export const REASONING_CHUNK_SIZE = 24

export function chunkText(text: string, size = TEXT_CHUNK_SIZE): string[] {
  const chunks: string[] = []
  for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size))
  return chunks
}

/** plan/task/queue 在 state 里的键，避免同一 run 内多张卡片互相覆盖 */
export function checklistKey(type: AiPart["type"], index: number) {
  return `${type}:${index}`
}

function custom(part: AiPart): AguiEvent {
  return { type: "CUSTOM", name: part.type, value: part }
}

function replaceOp(path: string, value: unknown): JsonPatchOp {
  return { op: "replace", path, value }
}

/**
 * 把一个 part 展开成 AG-UI 事件。
 *
 * 三条规矩：
 * - text 走 TEXT_MESSAGE_*，其余 part 一律有明确分支，靠 never 兜底防漏；
 * - 带 status 的卡片先发「全部 pending」的 STATE_SNAPSHOT，再用 STATE_DELTA 推进，
 *   这样消费端必须真的 apply patch 才能还原，往返测试才有意义；
 * - 前端交互组件（model-selector / prompt-input）也走 CUSTOM，协议层不判断渲染归属。
 */
export function toAguiEvents(
  part: AiPart,
  ids: AguiIds,
  index = 0
): AguiEvent[] {
  switch (part.type) {
    case "text":
      return [
        {
          type: "TEXT_MESSAGE_START",
          messageId: ids.messageId,
          role: "assistant",
        },
        ...chunkText(part.text).map(
          (delta): AguiEvent => ({
            type: "TEXT_MESSAGE_CONTENT",
            messageId: ids.messageId,
            delta,
          })
        ),
        { type: "TEXT_MESSAGE_END", messageId: ids.messageId },
      ]

    case "chain-of-thought":
      return [
        ...part.steps.flatMap(
          (step): AguiEvent[] => [
            { type: "STEP_STARTED", stepName: step.title },
            { type: "STEP_FINISHED", stepName: step.title },
          ]
        ),
        custom(part),
      ]

    case "plan":
    case "task":
      return checklistEvents(part, index)

    case "queue":
      return queueEvents(part, index)

    case "tool":
      return toolEvents(part, ids, index)

    case "reasoning":
      return reasoningEvents(part, ids, index)

    // 通用界面：先给 A2UI 操作序列（可增量绘制），再给整张快照（重连/漏事件兜底）
    case "openui":
      return [{ type: "CUSTOM", name: OPENUI_EVENT, value: part }]
    case "surface":
      return surfaceToAguiEvents(part.surface, `surface_${ids.messageId}_${index}`)

    case "confirmation":
    case "terminal":
    case "stack-trace":
    case "test-results":
    case "subagent":
    case "context":
    case "sources":
    case "inline-citation":
    case "file-tree":
    case "checkpoint":
    case "suggestion":
    case "model-selector":
    case "prompt-input":
    // 数学块整个 config 走 CUSTOM 带下去：渲染归属在前端，协议层不解释题目
    case "math":
      return [custom(part)]

    default: {
      const exhaustive: never = part
      throw new Error(`未映射的 part：${JSON.stringify(exhaustive)}`)
    }
  }
}

/**
 * reasoning 走官方的推理事件族（spec 1.0 · Event Streams · Reasoning）：
 *
 *   REASONING_START ─── 开跨度
 *     REASONING_MESSAGE_START
 *     REASONING_MESSAGE_CONTENT × N
 *     REASONING_MESSAGE_END
 *   REASONING_END ───── 关跨度
 *
 * 规范要求 run 结束前必须关掉所有跨度与消息，否则整个 run 判失败。
 * 官方没有耗时字段，durationMs 用一条 CUSTOM 补在末尾（与 tool.state 同一套做法）。
 */
function reasoningEvents(
  part: Part<"reasoning">,
  ids: AguiIds,
  index: number
): AguiEvent[] {
  const messageId = `reasoning_${ids.messageId}_${index}`

  const events: AguiEvent[] = [
    { type: "REASONING_START", messageId },
    { type: "REASONING_MESSAGE_START", messageId, role: "reasoning" },
    ...chunkText(part.text, REASONING_CHUNK_SIZE).map(
      (delta): AguiEvent => ({
        type: "REASONING_MESSAGE_CONTENT",
        messageId,
        delta,
      })
    ),
    { type: "REASONING_MESSAGE_END", messageId },
    { type: "REASONING_END", messageId },
  ]

  if (part.durationMs !== undefined) {
    events.push({
      type: "CUSTOM",
      name: "reasoning.duration",
      value: { messageId, durationMs: part.durationMs },
    })
  }

  return events
}

function checklistEvents(
  part: Part<"plan"> | Part<"task">,
  index: number
): AguiEvent[] {
  const key = checklistKey(part.type, index)
  const initial: AiPart = {
    ...part,
    items: part.items.map((item) => ({
      ...item,
      status: "pending" as TaskStatus,
    })),
  }

  const events: AguiEvent[] = [
    { type: "STATE_SNAPSHOT", snapshot: { [key]: initial } },
  ]

  part.items.forEach((item, i) => {
    if (item.status === "pending") return
    const path = `/${key}/items/${i}/status`
    events.push({ type: "STATE_DELTA", delta: [replaceOp(path, "running")] })
    if (item.status !== "running") {
      events.push({ type: "STATE_DELTA", delta: [replaceOp(path, item.status)] })
    }
  })

  return events
}

function queueEvents(part: Part<"queue">, index: number): AguiEvent[] {
  const key = checklistKey(part.type, index)
  const initial: AiPart = {
    ...part,
    groups: part.groups.map((group) => ({
      ...group,
      items: group.items.map((item) => ({
        ...item,
        status: "pending" as TaskStatus,
      })),
    })),
  }

  const events: AguiEvent[] = [
    { type: "STATE_SNAPSHOT", snapshot: { [key]: initial } },
  ]

  part.groups.forEach((group, g) => {
    group.items.forEach((item, i) => {
      if (item.status === "pending") return
      const path = `/${key}/groups/${g}/items/${i}/status`
      events.push({ type: "STATE_DELTA", delta: [replaceOp(path, "running")] })
      if (item.status !== "running") {
        events.push({ type: "STATE_DELTA", delta: [replaceOp(path, item.status)] })
      }
    })
  })

  return events
}

function toolEvents(
  part: Part<"tool">,
  ids: AguiIds,
  index: number
): AguiEvent[] {
  const toolCallId = `call_${ids.messageId}_${index}`
  const events: AguiEvent[] = [
    {
      type: "TOOL_CALL_START",
      toolCallId,
      toolCallName: part.name,
      parentMessageId: ids.messageId,
    },
    // args 在线上是 JSON 字符串分片；这里一次给全，消费端仍需 parse
    { type: "TOOL_CALL_ARGS", toolCallId, delta: JSON.stringify(part.input) },
    { type: "TOOL_CALL_END", toolCallId },
  ]

  if (part.output !== undefined) {
    events.push({
      type: "TOOL_CALL_RESULT",
      messageId: `tool_${toolCallId}`,
      toolCallId,
      content: part.output,
      role: "tool",
    })
  }

  // 协议里没有 error 字段，执行态补充在自定义事件上
  events.push({
    type: "CUSTOM",
    name: "tool.state",
    value: { toolCallId, state: part.state, language: part.language },
  })

  return events
}
