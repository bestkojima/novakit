import type { ComponentManifest, JsonValue, PropSchema, Surface, SurfaceNode } from "./types"

/**
 * 一处实现，三处复用：
 * - 渲染前校验（坏 props 不进组件，记 issue 而不是白屏）
 * - A2UI catalog 导出（同一份 schema 变成 JSON Schema）
 * - OpenUI 提示词生成（同名字段，模型不用背两套）
 */

export function isObject(value: unknown): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** JSON Pointer：/lesson/title → dataModel.lesson.title */
export function pointerGet(root: JsonValue | undefined, path: string): JsonValue | undefined {
  let current: JsonValue | undefined = root
  for (const raw of path.split("/").slice(path.startsWith("/") ? 1 : 0)) {
    if (raw === "") continue
    const segment = raw.replace(/~1/g, "/").replace(/~0/g, "~")
    if (Array.isArray(current)) {
      current = current[Number(segment)]
      continue
    }
    if (!isObject(current)) return undefined
    current = current[segment]
  }
  return current
}

/** 动态值：{"@path": "/lesson/title"}（A2UI 1.0）或 {"path": "/lesson/title"}（0.9） */
export function resolveDynamic(
  value: JsonValue,
  dataModel: Record<string, JsonValue>
): JsonValue {
  if (Array.isArray(value)) return value.map((item) => resolveDynamic(item, dataModel))
  if (!isObject(value)) return value

  const keys = Object.keys(value)
  const path = value["@path"] ?? (keys.length === 1 ? value["path"] : undefined)
  if (typeof path === "string") {
    const found = pointerGet(dataModel, path)
    return found ?? value["@default"] ?? null
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, resolveDynamic(item, dataModel)])
  )
}

export function resolveProps(
  raw: Record<string, JsonValue>,
  dataModel: Record<string, JsonValue>
): Record<string, JsonValue> {
  return Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [key, resolveDynamic(value, dataModel)])
  )
}

/** 把整张 surface 的绑定解析成字面值：OpenUI Lang 没有 dataModel，只能先展开 */
export function resolveSurface(surface: Surface): Surface {
  return {
    ...surface,
    nodes: surface.nodes.map((node) => ({
      ...node,
      props: resolveProps(node.props, surface.dataModel),
    })),
  }
}

export type CoercedProps = {
  props: Record<string, JsonValue | undefined>
  issues: string[]
}

export function coerceProps(
  spec: ComponentManifest,
  raw: Record<string, JsonValue>,
  dataModel: Record<string, JsonValue>
): CoercedProps {
  const props: Record<string, JsonValue | undefined> = {}
  const issues: string[] = []

  for (const [key, schema] of Object.entries(spec.props)) {
    const source = raw[key]
    if (source === undefined) {
      if (schema.required) issues.push(`缺少必填 prop：${key}`)
      props[key] = schema.default
      continue
    }
    const resolved = resolveDynamic(source, dataModel)
    if (resolved === null && schema.default !== undefined) {
      props[key] = schema.default
      continue
    }
    props[key] = checkValue(key, resolved, schema, issues)
  }

  for (const key of Object.keys(raw)) {
    if (!(key in spec.props)) issues.push(`忽略未声明的 prop：${key}`)
  }

  return { props, issues }
}

function checkValue(
  path: string,
  value: JsonValue,
  schema: PropSchema,
  issues: string[]
): JsonValue | undefined {
  switch (schema.type) {
    case "string": {
      if (typeof value !== "string") {
        issues.push(`${path} 应为字符串，收到 ${typeof value}`)
        return undefined
      }
      if (schema.enum && !schema.enum.includes(value)) {
        issues.push(`${path} 只能是 ${schema.enum.join(" / ")}，收到 ${value}`)
        return undefined
      }
      return value
    }

    case "number": {
      const num = typeof value === "number" ? value : Number(value)
      if (!Number.isFinite(num)) {
        issues.push(`${path} 应为数字，收到 ${JSON.stringify(value)}`)
        return undefined
      }
      return num
    }

    case "boolean": {
      if (typeof value !== "boolean") {
        issues.push(`${path} 应为布尔值`)
        return undefined
      }
      return value
    }

    case "children": {
      if (!Array.isArray(value)) {
        issues.push(`${path} 应为子组件 id 数组`)
        return undefined
      }
      const ids = value.filter((item): item is string => typeof item === "string")
      if (ids.length !== value.length) issues.push(`${path} 里混入了非字符串的子组件 id`)
      return ids
    }

    case "action": {
      if (!isObject(value) || typeof value.name !== "string") {
        issues.push(`${path} 应为 {name, context?} 形式的动作`)
        return undefined
      }
      return value
    }

    case "array": {
      if (!Array.isArray(value)) {
        issues.push(`${path} 应为数组`)
        return undefined
      }
      if (!schema.items) return value
      const items: JsonValue[] = []
      value.forEach((item, index) => {
        const checked = checkValue(`${path}[${index}]`, item, schema.items!, issues)
        if (checked !== undefined) items.push(checked)
      })
      return items
    }

    case "object": {
      if (!isObject(value)) {
        issues.push(`${path} 应为对象`)
        return undefined
      }
      const result: Record<string, JsonValue> = {}
      for (const [key, child] of Object.entries(schema.properties ?? {})) {
        const item = value[key]
        if (item === undefined) {
          if (child.required) issues.push(`${path}.${key} 缺失`)
          else if (child.default !== undefined) result[key] = child.default
          continue
        }
        const checked = checkValue(`${path}.${key}`, item, child, issues)
        if (checked !== undefined) result[key] = checked
      }
      return result
    }

    default: {
      return value
    }
  }
}

export function propToJsonSchema(schema: PropSchema): Record<string, unknown> {
  const base: Record<string, unknown> = { description: schema.description }
  switch (schema.type) {
    case "children":
      return { ...base, type: "array", items: { type: "string" } }
    case "action":
      return {
        ...base,
        type: "object",
        properties: {
          name: { type: "string" },
          context: { type: "object" },
        },
        required: ["name"],
      }
    case "array":
      return {
        ...base,
        type: "array",
        items: schema.items ? propToJsonSchema(schema.items) : {},
      }
    case "object":
      return {
        ...base,
        type: "object",
        properties: Object.fromEntries(
          Object.entries(schema.properties ?? {}).map(([key, child]) => [
            key,
            propToJsonSchema(child),
          ])
        ),
        required: Object.entries(schema.properties ?? {})
          .filter(([, child]) => child.required)
          .map(([key]) => key),
      }
    default:
      return { ...base, type: schema.type, ...(schema.enum ? { enum: schema.enum } : {}) }
  }
}

export function componentToJsonSchema(spec: ComponentManifest): Record<string, unknown> {
  return {
    type: "object",
    description: spec.description,
    properties: Object.fromEntries(
      Object.entries(spec.props).map(([key, schema]) => [key, propToJsonSchema(schema)])
    ),
    required: Object.entries(spec.props)
      .filter(([, schema]) => schema.required)
      .map(([key]) => key),
  }
}

/** 组件里取值的窄化小工具，避免每处都做 as */
export function str(
  props: Record<string, JsonValue | undefined>,
  key: string,
  fallback = ""
): string {
  const value = props[key]
  return typeof value === "string" ? value : fallback
}

export function num(
  props: Record<string, JsonValue | undefined>,
  key: string,
  fallback: number
): number {
  const value = props[key]
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

export function bool(
  props: Record<string, JsonValue | undefined>,
  key: string,
  fallback = false
): boolean {
  const value = props[key]
  return typeof value === "boolean" ? value : fallback
}

export function list(
  props: Record<string, JsonValue | undefined>,
  key: string
): JsonValue[] {
  const value = props[key]
  return Array.isArray(value) ? value : []
}

export function childIds(node: SurfaceNode): string[] {
  return asArray(node.children).filter((item): item is string => typeof item === "string")
}
