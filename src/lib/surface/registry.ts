import type { ComponentManifest, ComponentSpec } from "./types"
import { componentToJsonSchema } from "./schema"

/**
 * 组件注册表：一份清单，三种出口
 * - 前端渲染：type → render
 * - A2UI：type → JSON Schema（catalog）
 * - OpenUI：type → 位置参数签名（提示词里给模型看）
 *
 * 只认这张表，意味着加组件 = 加一条 manifest，不动渲染器、不动适配器。
 * 泛型参数让「只有清单」的目录（脚本、服务端）也能创建，无需造假 render。
 */

export type Catalog<T extends ComponentManifest = ComponentManifest> = {
  id: string
  version: string
  components: Map<string, T>
}

export function createCatalog<T extends ComponentManifest>(
  id: string,
  components: T[],
  version = "1.0.0"
): Catalog<T> {
  const map = new Map<string, T>()

  for (const spec of components) {
    if (map.has(spec.type)) {
      throw new Error(`组件 type 重复：${spec.type}`)
    }
    if (!/^[A-Z][A-Za-z0-9]*$/.test(spec.type)) {
      // A2UI 与 OpenUI 都用组件名做标识，大写驼峰两边都不需要转义
      throw new Error(`组件名应为大写驼峰：${spec.type}`)
    }
    for (const [key, schema] of Object.entries(spec.props)) {
      if (schema.type === "array" && !schema.items) {
        throw new Error(`${spec.type}.${key} 是 array，必须声明 items`)
      }
      if (schema.type === "object" && !schema.properties) {
        throw new Error(`${spec.type}.${key} 是 object，必须声明 properties`)
      }
    }
    for (const key of spec.positional ?? []) {
      if (!(key in spec.props)) {
        throw new Error(`${spec.type} 的 positional 里出现了未声明的 prop：${key}`)
      }
    }
    map.set(spec.type, spec)
  }

  return { id, version, components: map }
}

export function lookup<T extends ComponentManifest>(
  catalog: Catalog<T>,
  type: string
): T | undefined {
  return catalog.components.get(type)
}

export function catalogTypes(catalog: Catalog): string[] {
  return [...catalog.components.keys()]
}

/** A2UI catalog 的组件部分（外部再包一层 catalogId / version） */
export function catalogComponentSchemas(catalog: Catalog): Record<string, unknown> {
  return Object.fromEntries(
    [...catalog.components.values()].map((spec) => [spec.type, componentToJsonSchema(spec)])
  )
}

/** 给模型看的组件说明书：OpenUI Lang 与 A2UI 都能用同一份签名 */
export function describeCatalog(catalog: Catalog): string {
  const lines: string[] = []
  for (const spec of catalog.components.values()) {
    const params = (spec.positional ?? Object.keys(spec.props)).map((key) => {
      const schema = spec.props[key]
      const optional = schema?.required ? "" : "?"
      return `${key}${optional}`
    })
    lines.push(`- ${spec.type}(${params.join(", ")}): ${spec.description}`)
  }
  return lines.join("\n")
}

/** 渲染器用的窄化：确认清单确实绑定了 render */
export function isRenderable(spec: ComponentManifest): spec is ComponentSpec {
  return typeof (spec as ComponentSpec).render === "function"
}
