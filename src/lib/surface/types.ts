import type { ReactNode } from "react"

/**
 * 万用组件接口（Surface）。
 *
 * 只做一件事：把「Agent 想画什么」压成一种数据形态 —— 扁平的组件列表 + 数据模型。
 * A2UI 的消息、OpenUI Lang 的语句、本地配置文件三者都能无损落到这里，
 * 渲染器只认这一种形态，因此 AG-UI 换协议、换生成方式都不需要改渲染。
 *
 * 选择扁平列表而不是树：A2UI 原生就是扁平 + children 引用；OpenUI 的每条语句
 * 也正好对应一个具名节点，两边都能一对一映射，避免来回转换时丢信息。
 */

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

/**
 * prop 的静态描述：既是运行时校验规则，也是 A2UI catalog 的 JSON Schema 片段。
 * 只覆盖组件真正用得到的子集，不追求完整 JSON Schema。
 */
export type PropSchema = {
  type: "string" | "number" | "boolean" | "array" | "object" | "children" | "action"
  description?: string
  required?: boolean
  /** 字符串枚举，越界即视为非法 */
  enum?: string[]
  default?: JsonValue
  /** array 的元素描述 */
  items?: PropSchema
  /** object 的字段描述 */
  properties?: Record<string, PropSchema>
}

/** 渲染出错的兜底上下文：让组件自己决定怎么降级，而不是整块消失 */
export type RenderContext = {
  node: SurfaceNode
  surface: Surface
  /** 已解析动态绑定、补过默认值、并通过校验的 props */
  props: Record<string, JsonValue | undefined>
  children?: ReactNode
  /** 校验期发现的问题（未知 prop、类型不符等），组件可选择性展示 */
  issues: string[]
  /** 触发动作：默认回传 agent，target=surface 时由宿主本地处理 */
  emit: (name: string, context?: Record<string, JsonValue>) => void
}

/**
 * 组件清单（协议层）：纯数据，不含 React。
 * 服务端要导出 A2UI catalog、要生成 OpenUI 提示词时，只需要这一层。
 */
export type ComponentManifest = {
  /** 组件名：同时是 A2UI 的 component 名和 OpenUI 的调用名 */
  type: string
  description: string
  category: "layout" | "content" | "input" | "math"
  props: Record<string, PropSchema>
  /** OpenUI 位置参数顺序，缺省按 props 的键序 */
  positional?: string[]
  /** A2UI catalog 的放置约束：只有这些父组件可以包住它 */
  allowedParents?: string[]
}

/** 清单 + 渲染绑定：前端注册表里用的就是这一种 */
export type ComponentSpec = ComponentManifest & {
  render: (ctx: RenderContext) => ReactNode
}

export function bindRender(
  manifest: ComponentManifest,
  render: (ctx: RenderContext) => ReactNode
): ComponentSpec {
  return { ...manifest, render }
}

export type SurfaceNode = {
  id: string
  type: string
  props: Record<string, JsonValue>
  /** 子组件 id，顺序即布局顺序 */
  children?: string[]
}

export type Surface = {
  surfaceId: string
  catalogId: string
  /** 根组件 id */
  root: string
  nodes: SurfaceNode[]
  dataModel: Record<string, JsonValue>
}

/** A2UI 兼容的动作对象：name + context，外加定位信息 */
export type UiAction = {
  name: string
  surfaceId: string
  nodeId: string
  context?: Record<string, JsonValue>
}
