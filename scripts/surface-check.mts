import { lessonSurface } from "../src/config/surfaces/lesson"
import { MANIFEST_LIST, MANIFESTS } from "../src/lib/surface/manifests"
import { createCatalog } from "../src/lib/surface/registry"
import { surfaceFromA2ui, toA2uiCatalog, toA2uiMessages } from "../src/lib/surface/a2ui"
import { surfaceFromOpenUi, toOpenUiLang } from "../src/lib/surface/openui"
import { resolveSurface } from "../src/lib/surface/schema"
import { surfaceToAguiEvents } from "../src/lib/surface/agui"
import type { JsonValue, Surface } from "../src/lib/surface/types"

/**
 * 万用接口的自检：验证「配置文件 / A2UI / OpenUI」三种入口真的等价。
 *
 * 只依赖 manifests（纯数据，不 import React），所以能在 node 里跑，
 * 也顺带证明服务端可以只拿清单就导出 catalog 与提示词。
 */

let failed = 0

function check(name: string, ok: boolean, detail = "") {
  if (ok) {
    console.log(`  ok   ${name}`)
    return
  }
  failed += 1
  console.error(`  FAIL ${name}${detail ? `\n       ${detail}` : ""}`)
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
    return `{${entries.map(([key, item]) => `${key}:${stable(item)}`).join(",")}}`
  }
  return JSON.stringify(value as JsonValue)
}

/** 逐节点比对；不看顺序，因为三种形态各自的自然顺序不同 */
function sameSurface(a: Surface, b: Surface): string | null {
  if (a.surfaceId !== b.surfaceId) return `surfaceId ${a.surfaceId} ≠ ${b.surfaceId}`
  if (a.root !== b.root) return `root ${a.root} ≠ ${b.root}`
  if (a.nodes.length !== b.nodes.length) return `节点数 ${a.nodes.length} ≠ ${b.nodes.length}`

  const byId = new Map(b.nodes.map((node) => [node.id, node]))
  for (const node of a.nodes) {
    const other = byId.get(node.id)
    if (!other) return `缺少节点 ${node.id}`
    if (node.type !== other.type) return `${node.id} 类型 ${node.type} ≠ ${other.type}`
    if (stable(node.children ?? []) !== stable(other.children ?? [])) {
      return `${node.id} 子节点 ${stable(node.children ?? [])} ≠ ${stable(other.children ?? [])}`
    }
    if (stable(node.props) !== stable(other.props)) {
      return `${node.id} props ${stable(node.props)} ≠ ${stable(other.props)}`
    }
  }
  return null
}

const catalog = createCatalog("novakit", MANIFEST_LIST, "1.0.0")

console.log("清单与 catalog")
check(
  "MANIFESTS 与 MANIFEST_LIST 数量一致",
  Object.keys(MANIFESTS).length === MANIFEST_LIST.length
)
check("catalog 收录了全部清单", MANIFEST_LIST.every((m) => catalog.components.get(m.type) === m))
const jsonCatalog = toA2uiCatalog(catalog) as Record<string, unknown>
check(
  "A2UI catalog 里每个组件都有 JSON Schema",
  MANIFEST_LIST.every((m) => {
    const components = jsonCatalog.components as Record<string, unknown>
    return components[m.type] !== undefined
  })
)

console.log("A2UI 往返")
const a2uiMessages = toA2uiMessages(lessonSurface)
const fromA2ui = surfaceFromA2ui(a2uiMessages, {
  surfaceId: lessonSurface.surfaceId,
  catalogId: lessonSurface.catalogId,
})
check("解析 A2UI 没有报错", fromA2ui.issues.length === 0, fromA2ui.issues.join("；"))
const a2uiDiff = sameSurface(lessonSurface, fromA2ui.surface)
check("A2UI 往返结构一致", a2uiDiff === null, a2uiDiff ?? "")
check(
  "A2UI 往返保留 dataModel",
  stable(lessonSurface.dataModel) === stable(fromA2ui.surface.dataModel),
  `${stable(fromA2ui.surface.dataModel)}`
)

console.log("OpenUI 往返")
const lang = toOpenUiLang(lessonSurface, catalog)
const fromOpenUi = surfaceFromOpenUi(lang, catalog, { surfaceId: lessonSurface.surfaceId })
check("解析 OpenUI 没有报错", fromOpenUi.issues.length === 0, fromOpenUi.issues.join("；"))
const resolved = resolveSurface(lessonSurface)
// Lang 里根节点只能用 `root = ...` 命名，回读时 id 必然是 root；其余节点 id 原样保留
const expected: Surface = {
  ...resolved,
  root: "root",
  nodes: resolved.nodes.map((node) =>
    node.id === resolved.root ? { ...node, id: "root" } : node
  ),
  dataModel: {},
}
const diff = sameSurface(expected, fromOpenUi.surface)
check("OpenUI 往返结构一致（dataModel 已展开）", diff === null, diff ?? "")

console.log("AG-UI 桥")
const events = surfaceToAguiEvents(lessonSurface)
check("至少产出两条事件", events.length >= 2)
const custom = events.find((event) => event.type === "CUSTOM")
check("带上 a2ui.operations 增量", Boolean(custom))
const snapshot = events.find((event) => event.type === "ACTIVITY_SNAPSHOT")
check(
  "快照里能取回同一张 surface",
  Boolean(snapshot && "content" in snapshot && stable(snapshot.content) === stable({ surface: lessonSurface }))
)

console.log("")
if (failed > 0) {
  console.error(`surface-check: ${failed} 项不通过`)
  process.exit(1)
}
console.log("surface-check: 全部通过")
