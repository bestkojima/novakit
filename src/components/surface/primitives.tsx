import { Badge as UiBadge } from "@/components/ui/badge"
import { Button as UiButton } from "@/components/ui/button"
import { Card as UiCard } from "@/components/ui/card"
import { MANIFESTS } from "@/lib/surface/manifests"
import { bool, isObject, str } from "@/lib/surface/schema"
import { bindRender } from "@/lib/surface/types"
import { cn } from "@/lib/utils"

/**
 * 布局与文本原语：schema 在 manifests.ts，这里只写渲染。
 * 它们不承载业务语义，只负责「agent 拼界面」时最常要的那几块积木。
 */

const GAP: Record<string, string> = {
  none: "gap-0",
  sm: "gap-1.5",
  md: "gap-3",
  lg: "gap-5",
}

const gapClass = (value: string) => GAP[value] ?? GAP.md

const TONE: Record<string, string> = {
  default: "text-foreground",
  muted: "text-muted-foreground",
  accent: "text-foreground",
}

const SIZE: Record<string, string> = {
  sm: "text-xs leading-5",
  md: "text-sm leading-6",
  lg: "text-base leading-7 font-medium",
}

export const Column = bindRender(MANIFESTS.Column, ({ props, children }) => (
  <div className={cn("flex w-full flex-col", gapClass(str(props, "gap", "md")))}>{children}</div>
))

export const Row = bindRender(MANIFESTS.Row, ({ props, children }) => (
  <div className={cn("flex w-full flex-wrap items-center", gapClass(str(props, "gap", "sm")))}>
    {children}
  </div>
))

export const Panel = bindRender(MANIFESTS.Panel, ({ props, children }) => {
  const title = str(props, "title")
  const description = str(props, "description")
  return (
    <UiCard className="w-full max-w-[520px] gap-3 p-4">
      {title || description ? (
        <div className="flex flex-col gap-0.5">
          {title ? <p className="text-sm font-semibold">{title}</p> : null}
          {description ? (
            <p className="text-xs leading-5 text-muted-foreground">{description}</p>
          ) : null}
        </div>
      ) : null}
      {children}
    </UiCard>
  )
})

export const Text = bindRender(MANIFESTS.Text, ({ props }) => (
  <p
    className={cn(
      "w-full whitespace-pre-line",
      TONE[str(props, "tone", "default")] ?? TONE.default,
      SIZE[str(props, "size", "md")] ?? SIZE.md
    )}
  >
    {str(props, "text")}
  </p>
))

export const Note = bindRender(MANIFESTS.Note, ({ props }) => (
  <div
    className={cn(
      "w-full rounded-md bg-muted px-3 py-2 text-xs leading-5",
      bool(props, "strong") ? "text-foreground" : "text-muted-foreground"
    )}
  >
    {str(props, "text")}
  </div>
))

export const Badge = bindRender(MANIFESTS.Badge, ({ props }) => (
  <UiBadge
    variant={
      str(props, "variant", "outline") as "default" | "secondary" | "outline" | "destructive"
    }
    className="w-fit bg-background/60 text-[11px] font-normal"
  >
    {str(props, "label")}
  </UiBadge>
))

export const Button = bindRender(MANIFESTS.Button, ({ props, emit }) => {
  const action = props.action
  const name = isObject(action) && typeof action.name === "string" ? action.name : ""
  const context = isObject(action) && isObject(action.context) ? action.context : undefined

  return (
    <UiButton
      size="sm"
      variant={str(props, "variant", "outline") as "default" | "secondary" | "outline" | "ghost"}
      className="w-fit"
      onClick={() => {
        if (name) emit(name, context)
      }}
    >
      {str(props, "label")}
    </UiButton>
  )
})
