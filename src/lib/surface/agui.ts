import type { AguiEvent } from "@/lib/agui/types"
import { A2UI_VERSION, surfaceFromA2ui, toA2uiMessages } from "./a2ui"
import { isObject } from "./schema"
import type { Surface, UiAction } from "./types"

/**
 * AG-UI 桥：Surface 与事件流的接缝。
 *
 * 出去的形状（服务端 → 前端）：
 *   1. CUSTOM `a2ui.operations`：逐条 A2UI 消息，可增量增量地画；
 *   2. ACTIVITY_SNAPSHOT（activityType=a2ui-surface）：整张 surface 的去重快照，
 *      前端重连或漏事件时用它兜底对齐。
 *
 * 回来的形状（前端 → 服务端）：`A2UI user action:` + JSON，与中间件约定一致，
 * 这样 agent 侧不需要为我们多写一套解析。
 */

export const A2UI_ACTIVITY_TYPE = "a2ui-surface"
export const A2UI_OPERATIONS_CUSTOM = "a2ui.operations"
export const A2UI_OPERATIONS_KEY = "a2ui_operations"
export const A2UI_ACTION_PREFIX = "A2UI user action:"

export function surfaceToAguiEvents(
  surface: Surface,
  messageId = `surface-${surface.surfaceId}`
): AguiEvent[] {
  return [
    {
      type: "CUSTOM",
      name: A2UI_OPERATIONS_CUSTOM,
      value: {
        surfaceId: surface.surfaceId,
        version: A2UI_VERSION,
        operations: toA2uiMessages(surface),
      },
    },
    {
      type: "ACTIVITY_SNAPSHOT",
      messageId,
      activityType: A2UI_ACTIVITY_TYPE,
      replace: true,
      content: { surface },
    },
  ]
}

export function surfaceFromActivity(content: unknown): Surface | null {
  if (!isObject(content)) return null
  const surface = content.surface
  if (!isObject(surface)) return null
  if (typeof surface.surfaceId !== "string" || !Array.isArray(surface.nodes)) return null
  return surface as unknown as Surface
}

/**
 * 工具结果里的 A2UI 固定信封：`{ a2ui_operations: [...] }`。
 * 也接受裸露的数组，方便工具少包一层。
 */
export function a2uiOperationsFromToolResult(content: string): unknown[] | null {
  const trimmed = content.trim()
  if (!trimmed) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return null
  }

  if (Array.isArray(parsed)) return parsed
  if (isObject(parsed)) {
    const operations = parsed[A2UI_OPERATIONS_KEY] ?? parsed.operations
    if (Array.isArray(operations)) return operations
  }
  return null
}

/** 工具结果 → Surface（复用同一个解析器，前端不为信封单写分支） */
export function surfaceFromToolResult(
  content: string,
  fallback: { surfaceId?: string; catalogId?: string } = {}
): Surface | null {
  const operations = a2uiOperationsFromToolResult(content)
  if (!operations) return null
  const { surface } = surfaceFromA2ui(operations, fallback)
  return surface.nodes.length > 0 ? surface : null
}

export function surfaceActionToUserMessage(action: UiAction): string {
  return `${A2UI_ACTION_PREFIX}${JSON.stringify(action)}`
}
