import { useState } from "react"
import { Lightbulb } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import type { MathFeedback } from "@/lib/math/types"

/**
 * 所有数学块共用的题壳：题干 → 图示 → 操作条 → 反馈。
 * 固定三段式，保证「一屏一个交互焦点」，换组件不换阅读路径。
 */
export function MathShell({
  kindLabel,
  prompt,
  hints,
  feedback,
  actions,
  children,
}: {
  kindLabel: string
  prompt: string
  hints?: string[]
  feedback?: MathFeedback
  actions?: React.ReactNode
  children: React.ReactNode
}) {
  const [hintCount, setHintCount] = useState(0)
  const hint = hints?.slice(0, hintCount).at(-1)

  return (
    <Card className="w-full max-w-[520px] gap-0 overflow-hidden p-0">
      <div className="flex flex-col gap-2 border-b bg-muted/40 px-4 py-3">
        <Badge variant="outline" className="w-fit bg-background/60 text-[11px] font-normal">
          {kindLabel}
        </Badge>
        <p className="text-sm font-medium leading-6 text-foreground">{prompt}</p>
      </div>

      <div className="px-3 py-3 sm:px-4">{children}</div>

      {feedback && feedback.tone !== "idle" ? (
        <p
          role="status"
          aria-live="polite"
          className={cn(
            "mx-3 mb-1 rounded-md px-2.5 py-2 text-xs leading-5 sm:mx-4",
            feedback.tone === "ok" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
            feedback.tone === "error" && "bg-destructive/10 text-destructive",
            feedback.tone === "hint" && "bg-muted text-muted-foreground"
          )}
        >
          {feedback.text}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5 border-t px-3 py-2 sm:px-4">
        {actions}
        {hints?.length ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            onClick={() => setHintCount((count) => Math.min(count + 1, hints.length))}
            disabled={hintCount >= hints.length}
          >
            <Lightbulb />
            {hintCount === 0 ? "提示" : `提示 ${hintCount}/${hints.length}`}
          </Button>
        ) : null}
        {hint ? (
          <p className="w-full pt-1 text-xs leading-5 text-muted-foreground">{hint}</p>
        ) : null}
      </div>
    </Card>
  )
}
