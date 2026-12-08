import { Component, Fragment, useMemo } from "react"
import type { ErrorInfo, ReactNode } from "react"

import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { appCatalog } from "./catalog"
import { isRenderable, lookup, type Catalog } from "./registry"
import { coerceProps } from "./schema"
import type { ComponentSpec, JsonValue, Surface, UiAction } from "./types"

/**
 * 渲染器：只认 Surface，不认来源。
 * 因此「A2UI 消息」「OpenUI 文本」「本地配置文件」走的是同一条渲染路径，
 * 换协议只需要换适配器，组件实现一行都不用动。
 *
 * 三个兜底都在这里，而不是在组件里：
 * - 未知组件 / 节点不存在 / 组件树成环 → 虚线卡片说明问题，不整块消失
 * - 单个组件抛错 → 边界隔离，其余节点照常渲染
 */

const MAX_DEPTH = 32

export type SurfaceViewProps = {
  surface: Surface
  catalog?: Catalog<ComponentSpec>
  /** 动作回传：宿主决定是发给 agent 还是本地处理 */
  onAction?: (action: UiAction) => void
  className?: string
}

export function SurfaceView({
  surface,
  catalog = appCatalog,
  onAction,
  className,
}: SurfaceViewProps) {
  const index = useMemo(
    () => new Map(surface.nodes.map((node) => [node.id, node])),
    [surface]
  )

  if (!surface.root || !index.has(surface.root)) {
    return (
      <FallbackCard
        title="这张界面没有可渲染的根组件"
        detail={`surfaceId=${surface.surfaceId} root=${surface.root || "(空)"}`}
      />
    )
  }

  const renderNode = (id: string, trail: string[]): ReactNode => {
    if (trail.length > MAX_DEPTH) {
      return <FallbackCard title="组件嵌套过深" detail={[...trail, id].join(" → ")} />
    }

    const node = index.get(id)
    if (!node) return <FallbackCard title="节点不存在" detail={`引用 ${id}`} />

    if (trail.includes(id)) {
      return <FallbackCard title="组件树成环" detail={[...trail, id].join(" → ")} />
    }

    const registered = lookup(catalog, node.type)
    if (!registered) {
      return (
        <FallbackCard
          title={`未注册的组件：${node.type}`}
          detail={`节点 ${id}，可用：${[...catalog.components.keys()].join(", ")}`}
        />
      )
    }

    if (!isRenderable(registered)) {
      return <FallbackCard title={`组件没有渲染实现：${node.type}`} detail={`节点 ${id}`} />
    }

    const spec = registered

    const { props, issues } = coerceProps(spec, node.props, surface.dataModel)
    const children = node.children?.length
      ? node.children.map((childId) => (
          <Fragment key={childId}>{renderNode(childId, [...trail, id])}</Fragment>
        ))
      : undefined

    return (
      <SurfaceBoundary key={id} nodeId={id} type={node.type}>
        {spec.render({
          node,
          surface,
          props,
          children,
          issues,
          emit: (name: string, context?: Record<string, JsonValue>) => {
            onAction?.({
              name,
              surfaceId: surface.surfaceId,
              nodeId: node.id,
              ...(context ? { context } : {}),
            })
          },
        })}
      </SurfaceBoundary>
    )
  }

  return (
    <div
      data-surface-id={surface.surfaceId}
      data-surface-catalog={catalog.id}
      className={cn("flex w-full flex-col gap-2", className)}
    >
      {renderNode(surface.root, [])}
    </div>
  )
}

type BoundaryState = { error: Error | null }

class SurfaceBoundary extends Component<
  { nodeId: string; type: string; children: ReactNode },
  BoundaryState
> {
  state: BoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[surface] ${this.props.type}#${this.props.nodeId} 渲染失败`, error, info.componentStack)
  }

  render() {
    if (this.state.error) {
      return (
        <FallbackCard
          title={`${this.props.type} 渲染失败`}
          detail={this.state.error.message}
        />
      )
    }
    return this.props.children
  }
}

function FallbackCard({ title, detail }: { title: string; detail?: string }) {
  return (
    <Card className="w-full gap-1 border-dashed border-destructive/40 bg-destructive/5 p-3">
      <p className="text-xs font-medium text-destructive">{title}</p>
      {detail ? (
        <p className="break-all font-mono text-[11px] leading-4 text-muted-foreground">{detail}</p>
      ) : null}
    </Card>
  )
}
