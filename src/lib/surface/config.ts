import type { JsonValue, Surface, SurfaceNode } from "./types"

/**
 * 配置文件形态：就是想被写进 .ts / .json 的那一层。
 * 校验在做成 Surface 的一次性关口，坏配置在启动时就炸，不留到渲染期。
 */

export const DEFAULT_CATALOG_ID = "novakit"

export type SurfaceConfig = {
  surfaceId: string
  catalogId?: string
  root: string
  nodes: SurfaceNode[]
  dataModel?: Record<string, JsonValue>
}

export function defineSurface(config: SurfaceConfig): Surface {
  const byId = new Map<string, SurfaceNode>()

  for (const node of config.nodes) {
    if (byId.has(node.id)) throw new Error(`节点 id 重复：${node.id}`)
    byId.set(node.id, node)
  }

  if (!byId.has(config.root)) {
    throw new Error(`root 不在 nodes 里：${config.root}`)
  }

  for (const node of config.nodes) {
    for (const child of node.children ?? []) {
      if (!byId.has(child)) throw new Error(`${node.id} 引用了不存在的子节点：${child}`)
    }
  }

  const state = new Map<string, "visiting" | "done">()
  const walk = (id: string, trail: string[]) => {
    const status = state.get(id)
    if (status === "done") return
    if (status === "visiting") {
      throw new Error(`组件树有环：${[...trail, id].join(" → ")}`)
    }
    state.set(id, "visiting")
    for (const child of byId.get(id)?.children ?? []) walk(child, [...trail, id])
    state.set(id, "done")
  }
  walk(config.root, [])

  const orphan = config.nodes.filter((node) => !state.has(node.id)).map((node) => node.id)
  if (orphan.length) throw new Error(`这些节点从 root 不可达：${orphan.join(", ")}`)

  return {
    surfaceId: config.surfaceId,
    catalogId: config.catalogId ?? DEFAULT_CATALOG_ID,
    root: config.root,
    nodes: config.nodes,
    dataModel: config.dataModel ?? {},
  }
}
