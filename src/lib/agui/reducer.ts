import type { AiPart } from "@/lib/ai-types"
import { OPENUI_EVENT } from "@/lib/lesson-catalog"
import type { StreamEvent } from "@/lib/mock-model-provider"
import { surfaceFromA2ui } from "@/lib/surface/a2ui"
import { A2UI_ACTIVITY_TYPE, A2UI_OPERATIONS_CUSTOM, surfaceFromActivity } from "@/lib/surface/agui"
import type { Surface } from "@/lib/surface/types"
import type { AguiEvent, JsonPatchOp } from "./types"

/**
 * reducer 的输出就是 provider 的输出。
 *
 * `part-patch` 已经在 `StreamEvent` 里：一次 run 内同一张卡片会变（工具 running → done、
 * surface 增量刷新），靠 key 原地替换。UI 侧按 key 定位即可。
 */
export type AguiStreamEvent = StreamEvent

export type AguiReducerSnapshot = {
  content: string
  parts: AiPart[]
  /** 纯前端交互组件，不进 parts，避免被当成 agent 输出渲染两次 */
  uiParts: AiPart[]
}

const UI_ONLY: ReadonlySet<AiPart["type"]> = new Set([
  "model-selector",
  "prompt-input",
])

const LEGACY_CUSTOM = new Set<string>([
  "chain-of-thought", "confirmation", "terminal", "stack-trace", "test-results",
  "subagent", "context", "sources", "inline-citation", "file-tree", "checkpoint",
  "suggestion", "model-selector", "prompt-input", "math",
])

function parseArgs(raw: string): string {
  try {
    const value: unknown = JSON.parse(raw)
    return typeof value === "string" ? value : raw
  } catch {
    // 还没拼完的分片，保持原文，后续分片到达会覆盖
    return raw
  }
}

/** 按 JSON Pointer 的段路径做不可变更新 */
function setPath(target: unknown, segments: string[], value: unknown): unknown {
  const [head, ...rest] = segments
  if (head === undefined) return value
  if (head === "__proto__" || head === "constructor" || head === "prototype") return target

  if (Array.isArray(target)) {
    const copy = target.slice()
    const index = Number(head)
    copy[index] = rest.length ? setPath(copy[index], rest, value) : value
    return copy
  }

  const source = (target ?? {}) as Record<string, unknown>
  return {
    ...source,
    [head]: rest.length ? setPath(source[head], rest, value) : value,
  }
}

/** 路径首段是 state 里的键（如 plan:0），part 内部从第二段开始 */
function applyPatch(part: AiPart, op: JsonPatchOp): AiPart {
  if (op.op === "remove") return part
  const segments = op.path.split("/").slice(2)
  return setPath(part, segments, op.value) as AiPart
}

export function createAguiReducer() {
  let content = ""
  const parts: AiPart[] = []
  const uiParts: AiPart[] = []
  const indexByKey = new Map<string, number>()
  const toolIndex = new Map<string, number>()
  const argsBuffer = new Map<string, string>()
  const reasoningIndex = new Map<string, number>()

  const surfaceIndex = new Map<string, number>()

  /** 同一张 surfaceId 只占一张卡片：后到的快照原地替换，不追加 */
  function upsertSurface(surface: Surface): AguiStreamEvent[] {
    const key = `surface:${surface.surfaceId}`
    const part: AiPart = { type: "surface", surface }
    const existing = surfaceIndex.get(key)
    if (existing === undefined) {
      surfaceIndex.set(key, parts.length)
      parts.push(part)
      return [{ type: "part", part, key }]
    }
    parts[existing] = part
    return [{ type: "part-patch", key, part }]
  }

  function push(event: AguiEvent): AguiStreamEvent[] {
    switch (event.type) {
      case "TEXT_MESSAGE_CONTENT":
        content += event.delta
        return [{ type: "text-delta", delta: event.delta }]

      case "TOOL_CALL_START": {
        const key = `tool:${event.toolCallId}`
        const part: AiPart = {
          type: "tool",
          id: event.toolCallId,
          name: event.toolCallName,
          input: "",
          state: "running",
        }
        toolIndex.set(event.toolCallId, parts.length)
        parts.push(part)
        return [{ type: "part", part, key }]
      }

      case "TOOL_CALL_ARGS": {
        const index = toolIndex.get(event.toolCallId)
        if (index === undefined) return []
        const raw = (argsBuffer.get(event.toolCallId) ?? "") + event.delta
        argsBuffer.set(event.toolCallId, raw)
        const part = { ...(parts[index] as AiPart), input: parseArgs(raw) } as AiPart
        parts[index] = part
        return [{ type: "part-patch", key: `tool:${event.toolCallId}`, part }]
      }

      case "TOOL_CALL_RESULT": {
        const index = toolIndex.get(event.toolCallId)
        if (index === undefined) return []
        const current = parts[index]
        if (current?.type !== "tool") return []
        const part: AiPart = {
          ...current,
          output: event.content,
          state: current.state === "error" ? "error" : "done",
        }
        parts[index] = part
        return [{ type: "part-patch", key: `tool:${event.toolCallId}`, part }]
      }

      // 推理事件族：跨度只做配对，卡片由 MESSAGE_* 组装
      case "REASONING_MESSAGE_START": {
        const key = `reasoning:${event.messageId}`
        const part: AiPart = { type: "reasoning", running: true, text: "" }
        reasoningIndex.set(event.messageId, parts.length)
        parts.push(part)
        return [{ type: "part", part, key }]
      }

      case "REASONING_MESSAGE_CONTENT": {
        const index = reasoningIndex.get(event.messageId)
        if (index === undefined) return []
        const current = parts[index]
        if (current?.type !== "reasoning") return []

        const part: AiPart = { ...current, text: current.text + event.delta }
        parts[index] = part
        return [{ type: "part-patch", key: `reasoning:${event.messageId}`, part }]
      }

      case "REASONING_MESSAGE_END": {
        const index = reasoningIndex.get(event.messageId)
        if (index === undefined) return []
        const current = parts[index]
        if (current?.type !== "reasoning") return []

        const part: AiPart = { ...current, running: false }
        parts[index] = part
        return [{ type: "part-patch", key: `reasoning:${event.messageId}`, part }]
      }

      case "REASONING_START":
      case "REASONING_END":
        return []

      case "CUSTOM": {
        if (!event.value || typeof event.value !== "object") return []

        if (event.name === OPENUI_EVENT) {
          const value = event.value as { type?: unknown; source?: unknown }
          if (value.type !== "openui" || typeof value.source !== "string" ||
              !value.source.trim() || value.source.length > 4096) return []
          const part: AiPart = { type: "openui", source: value.source }
          parts.push(part)
          return [{ type: "part", part }]
        }

        // A2UI 操作序列：增量绘制入口（value 是 {surfaceId, operations}）
        if (event.name === A2UI_OPERATIONS_CUSTOM) {
          const value = event.value as { surfaceId?: string; operations?: unknown }
          if (!Array.isArray(value.operations)) return []
          const { surface } = surfaceFromA2ui(value.operations, {
            surfaceId: value.surfaceId,
          })
          return surface.nodes.length ? upsertSurface(surface) : []
        }

        if (event.name === "reasoning.duration") {
          const value = event.value as { messageId: string; durationMs: number }
          const index = reasoningIndex.get(value.messageId)
          if (index === undefined) return []
          const current = parts[index]
          if (current?.type !== "reasoning") return []

          const part: AiPart = { ...current, durationMs: value.durationMs }
          parts[index] = part
          return [
            { type: "part-patch", key: `reasoning:${value.messageId}`, part },
          ]
        }

        if (event.name === "tool.state") {
          const value = event.value as {
            toolCallId: string
            state: string
            language?: string
          }
          if (value.state !== "running" && value.state !== "done" && value.state !== "error") return []
          const index = toolIndex.get(value.toolCallId)
          if (index === undefined) return []
          const part = {
            ...(parts[index] as AiPart),
            state: value.state,
            ...(value.language ? { language: value.language } : {}),
          } as AiPart
          parts[index] = part
          return [{ type: "part-patch", key: `tool:${value.toolCallId}`, part }]
        }

        const part = event.value as AiPart
        if (event.name !== part.type || !LEGACY_CUSTOM.has(event.name)) return []
        if (UI_ONLY.has(part.type)) {
          uiParts.push(part)
          return []
        }

        parts.push(part)
        return part.type === "suggestion"
          ? [{ type: "part", part, trailing: true }]
          : [{ type: "part", part }]
      }

      case "STATE_SNAPSHOT": {
        const events: AguiStreamEvent[] = []
        for (const [key, value] of Object.entries(event.snapshot)) {
          const part = value as AiPart
          indexByKey.set(key, parts.length)
          parts.push(part)
          events.push({ type: "part", part, key })
        }
        return events
      }

      case "STATE_DELTA": {
        const touched = new Map<string, AiPart>()
        for (const op of event.delta) {
          const key = op.path.split("/")[1]
          const index = indexByKey.get(key)
          if (index === undefined) continue
          const next = applyPatch(parts[index], op)
          parts[index] = next
          touched.set(key, next)
        }
        return [...touched].map(([key, part]) => ({
          type: "part-patch" as const,
          key,
          part,
        }))
      }

      // 活动快照：a2ui-surface 的整张界面，重连或漏事件时用它对齐
      case "ACTIVITY_SNAPSHOT": {
        if (event.activityType !== A2UI_ACTIVITY_TYPE) return []
        const surface = surfaceFromActivity(event.content)
        return surface ? upsertSurface(surface) : []
      }

      case "RUN_STARTED":
      case "RUN_FINISHED":
      case "RUN_ERROR":
      case "STEP_STARTED":
      case "STEP_FINISHED":
      case "TEXT_MESSAGE_START":
      case "TEXT_MESSAGE_END":
      case "TOOL_CALL_END":
      case "MESSAGES_SNAPSHOT":
        return []

      default: return [] // A newer server may send event types this client does not render.
    }
  }

  return {
    push,
    snapshot: (): AguiReducerSnapshot => ({ content, parts, uiParts }),
  }
}
