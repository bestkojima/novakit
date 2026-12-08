import type { Catalog } from "./registry"
import { catalogComponentSchemas } from "./registry"
import { isObject } from "./schema"
import type { JsonValue, Surface, SurfaceNode } from "./types"

/**
 * A2UI 适配器。
 *
 * 解析同时吃 1.0（createSurface / updateComponents / updateDataModel）和
 * 0.9 的旧形态（beginRendering / surfaceUpdate / dataModelUpdate），
 * 因为后端升级常常滞后于前端，宽容解析比版本协商便宜。
 *
 * 序列化只写 1.0。dataModel 用 `{surfaceId, path, value}` 表达，
 * 这是 1.0 的 updateDataModel 与 0.9.1 的 contents 都能接受的最小交集。
 */

export const A2UI_VERSION = "1.0"

export type A2uiMessage = { [key: string]: JsonValue }

type ParseResult = { surface: Surface; issues: string[] }

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function pickObject(message: Record<string, JsonValue>, key: string): Record<string, JsonValue> | null {
  const value = message[key]
  return isObject(value) ? value : null
}

function deepFreezeCopy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function setPointer(
  root: Record<string, JsonValue>,
  path: string,
  value: JsonValue
): Record<string, JsonValue> {
  const segments = path.split("/").filter(Boolean)
  if (segments.length === 0) {
    return isObject(value) ? value : root
  }

  const next = deepFreezeCopy(root)
  let cursor: Record<string, JsonValue> = next
  for (const segment of segments.slice(0, -1)) {
    const child = cursor[segment]
    if (!isObject(child)) {
      const created: Record<string, JsonValue> = {}
      cursor[segment] = created
      cursor = created
      continue
    }
    cursor = child
  }
  const last = segments[segments.length - 1]!
  cursor[last] = value
  return next
}

function mergeDataModel(
  current: Record<string, JsonValue>,
  message: Record<string, JsonValue>
): Record<string, JsonValue> {
  const payload = message.value ?? message.data ?? message.contents ?? message.dataModel
  const path = typeof message.path === "string" ? message.path : undefined

  if (path !== undefined) {
    if (payload === undefined) return current
    return setPointer(current, path, payload)
  }
  return isObject(payload) ? { ...current, ...payload } : current
}

function applyComponent(
  entry: unknown,
  nodes: Map<string, SurfaceNode>,
  issues: string[]
): void {
  if (!isObject(entry)) {
    issues.push("组件条目不是对象，已跳过")
    return
  }

  const id = typeof entry.id === "string" ? entry.id : ""
  if (!id) {
    issues.push("组件条目缺少 id，已跳过")
    return
  }

  let type = ""
  let props: Record<string, JsonValue> = {}
  const component = entry.component

  if (typeof component === "string") {
    type = component
    for (const [key, value] of Object.entries(entry)) {
      if (key === "id" || key === "component" || key === "children" || key === "child") continue
      props[key] = value
    }
  } else if (isObject(component)) {
    // 0.9 写法：component 是 {Text: {text: "..."}} 单键对象
    const key = Object.keys(component)[0]
    const body = key ? component[key] : undefined
    if (!key || !isObject(body)) {
      issues.push(`${id} 的 component 结构无法识别，已跳过`)
      return
    }
    type = key
    props = { ...body }
    for (const [k, value] of Object.entries(entry)) {
      if (k === "id" || k === "component") continue
      props[k] = value
    }
  } else {
    issues.push(`${id} 缺少 component 类型，已跳过`)
    return
  }

  const children = asArray(entry.children ?? entry.child).filter(
    (item): item is string => typeof item === "string"
  )

  nodes.set(id, {
    id,
    type,
    props,
    ...(children.length ? { children } : {}),
  })
}

/** 根节点没在协议里显式给出时，取「没有被任何节点当作子节点」的第一个 */
function pickRoot(nodes: SurfaceNode[]): string {
  const referenced = new Set<string>()
  for (const node of nodes) for (const child of node.children ?? []) referenced.add(child)
  const orphan = nodes.find((node) => !referenced.has(node.id))
  return orphan?.id ?? nodes[0]?.id ?? ""
}

export function surfaceFromA2ui(
  input: unknown,
  fallback: { surfaceId?: string; catalogId?: string } = {}
): ParseResult {
  const issues: string[] = []
  const nodes = new Map<string, SurfaceNode>()
  let surfaceId = fallback.surfaceId ?? "surface"
  let catalogId = fallback.catalogId ?? "app"
  let dataModel: Record<string, JsonValue> = {}

  const messages = Array.isArray(input) ? input : [input]

  for (const raw of messages) {
    if (!isObject(raw)) {
      issues.push("A2UI 消息不是对象，已跳过")
      continue
    }

    const create = pickObject(raw, "createSurface") ?? pickObject(raw, "beginRendering")
    if (create) {
      if (typeof create.surfaceId === "string") surfaceId = create.surfaceId
      if (typeof create.catalogId === "string") catalogId = create.catalogId
    }

    const update = pickObject(raw, "updateComponents") ?? pickObject(raw, "surfaceUpdate")
    if (update) {
      for (const entry of asArray(update.components)) applyComponent(entry, nodes, issues)
    }

    const data = pickObject(raw, "updateDataModel") ?? pickObject(raw, "dataModelUpdate")
    if (data) dataModel = mergeDataModel(dataModel, data)

    if (pickObject(raw, "deleteSurface")) {
      nodes.clear()
    }
  }

  const list = [...nodes.values()]
  if (list.length === 0) {
    issues.push("消息里没有可渲染的组件")
    return {
      surface: { surfaceId, catalogId, root: "", nodes: [], dataModel },
      issues,
    }
  }

  return {
    surface: { surfaceId, catalogId, root: pickRoot(list), nodes: list, dataModel },
    issues,
  }
}

function toComponentMessage(node: SurfaceNode): JsonValue {
  return {
    id: node.id,
    component: node.type,
    ...node.props,
    ...(node.children?.length ? { children: node.children } : {}),
  }
}

export function toA2uiMessages(surface: Surface): A2uiMessage[] {
  const messages: A2uiMessage[] = [
    {
      version: A2UI_VERSION,
      createSurface: { surfaceId: surface.surfaceId, catalogId: surface.catalogId },
    },
    {
      version: A2UI_VERSION,
      updateComponents: {
        surfaceId: surface.surfaceId,
        components: surface.nodes.map(toComponentMessage),
      },
    },
  ]

  if (Object.keys(surface.dataModel).length > 0) {
    messages.push({
      version: A2UI_VERSION,
      updateDataModel: {
        surfaceId: surface.surfaceId,
        path: "/",
        value: surface.dataModel,
      },
    })
  }

  return messages
}

/** A2UI catalog 文件：可直接交给 A2UI 的服务端 / 渲染器注册 */
export function toA2uiCatalog(catalog: Catalog): A2uiMessage {
  return {
    catalogId: catalog.id,
    version: catalog.version,
    components: catalogComponentSchemas(catalog) as JsonValue,
  }
}
