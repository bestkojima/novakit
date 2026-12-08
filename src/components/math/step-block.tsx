import { useEffect, useMemo, useRef, useState } from "react"
import { Check, ChevronDown, ChevronUp, GripVertical, Play, RotateCcw, Square } from "lucide-react"

import { MathShell } from "@/components/math/math-shell"
import { Button } from "@/components/ui/button"
import { checkOrder } from "@/lib/math/check"
import { cn } from "@/lib/utils"
import type {
  MathFeedback,
  StepBlock as StepBlockData,
  SubmissionPayload,
} from "@/lib/math/types"

/**
 * 推理步骤链：把打乱的步骤排回正确顺序，再逐步播放讲解。
 *
 * 排序三种方式并存：指针拖拽（触屏可用，不走 HTML5 DnD）、上移/下移按钮（触屏与读屏）、
 * 聚焦后 Alt + ↑/↓。拖拽单独存在会让键盘和读屏用户完全用不了，所以按钮不是冗余。
 */
export function StepBlock({
  block,
  onSubmit,
}: {
  block: StepBlockData
  onSubmit?: (payload: SubmissionPayload) => void
}) {
  const { config } = block
  const initialOrder = useMemo(() => config.steps.map((step) => step.id), [config.steps])
  const byId = useMemo(() => new Map(config.steps.map((step) => [step.id, step])), [config.steps])

  const [order, setOrder] = useState<string[]>(initialOrder)
  const [checked, setChecked] = useState<{ wrong: number[] } | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [announce, setAnnounce] = useState("")
  const [feedback, setFeedback] = useState<MathFeedback>({ tone: "idle", text: "" })
  const [playIndex, setPlayIndex] = useState<number | null>(null)
  const [attempt, setAttempt] = useState(0)

  const listRef = useRef<HTMLOListElement | null>(null)
  const dragRef = useRef<{ id: string; pointerId: number } | null>(null)

  const isPlaying = playIndex !== null && playIndex < config.answer.length
  const showReasons = config.showReasons ?? true

  useEffect(() => {
    if (playIndex === null || playIndex >= config.answer.length) return
    const timer = window.setTimeout(
      () => setPlayIndex((index) => (index === null ? null : index + 1)),
      1400
    )
    return () => window.clearTimeout(timer)
  }, [playIndex, config.answer.length])

  function moveItem(from: number, to: number) {
    if (from === to || to < 0 || to >= order.length) return
    setOrder((previous) => {
      const next = previous.slice()
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
    setChecked(null)
    setFeedback({ tone: "idle", text: "" })
  }

  function handlePointerDown(id: string) {
    return (event: React.PointerEvent<HTMLButtonElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId)
      dragRef.current = { id, pointerId: event.pointerId }
      setDraggingId(id)
      setAnnounce("已抓起，上下移动调整位置，也可以直接用上移下移按钮")
    }
  }

  function handlePointerMove(event: React.PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current
    const list = listRef.current
    if (!drag || !list || event.pointerId !== drag.pointerId) return

    const index = order.indexOf(drag.id)
    const rows = Array.from(list.children) as HTMLElement[]
    const previous = rows[index - 1]
    const next = rows[index + 1]
    const y = event.clientY

    if (previous && y < previous.getBoundingClientRect().top + previous.offsetHeight / 2) {
      moveItem(index, index - 1)
      setAnnounce(`第 ${index + 1} 步已上移到第 ${index} 位`)
      return
    }
    if (next && y > next.getBoundingClientRect().top + next.offsetHeight / 2) {
      moveItem(index, index + 1)
      setAnnounce(`第 ${index + 1} 步已下移到第 ${index + 2} 位`)
    }
  }

  function endDrag() {
    dragRef.current = null
    setDraggingId(null)
  }

  function handleCheck() {
    const result = checkOrder(order, config.answer)
    const nextAttempt = attempt + 1
    setAttempt(nextAttempt)
    setChecked({ wrong: result.wrong })
    setPlayIndex(null)
    setFeedback(
      result.correct
        ? { tone: "ok", text: "顺序全对。点「逐步讲解」看每一步为什么这么走。" }
        : {
            tone: "error",
            text: `第 ${result.firstWrong + 1} 步的位置不对：先问这一步要达成什么，再找对应依据。`,
          }
    )
    onSubmit?.({
      blockId: block.id,
      kind: "step",
      value: order,
      correct: result.correct,
      attempt: nextAttempt,
    })
  }

  function handlePlay() {
    setChecked(null)
    setFeedback({ tone: "idle", text: "" })
    setOrder(config.answer)
    setPlayIndex(0)
  }

  function handleReset() {
    setOrder(initialOrder)
    setChecked(null)
    setPlayIndex(null)
    setAttempt(0)
    setFeedback({ tone: "idle", text: "" })
  }

  const activeStep = playIndex === null ? null : byId.get(config.answer[playIndex] ?? "")

  return (
    <MathShell
      kindLabel="推理步骤链"
      prompt={block.prompt}
      hints={block.hints}
      feedback={feedback}
      actions={
        <>
          <Button size="sm" onClick={handleCheck} disabled={isPlaying}>
            <Check />
            检查顺序
          </Button>
          {isPlaying ? (
            <Button variant="outline" size="sm" onClick={() => setPlayIndex(null)}>
              <Square />
              停止讲解
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={handlePlay}>
              <Play />
              逐步讲解
            </Button>
          )}
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={handleReset}>
            <RotateCcw />
            重置
          </Button>
        </>
      }
    >
      <ol ref={listRef} className="flex flex-col gap-1.5" aria-label="可排序的推理步骤">
        {order.map((id, index) => {
          const step = byId.get(id)
          if (!step) return null
          const isWrong = checked?.wrong.includes(index) ?? false
          const isActive = activeStep?.id === id

          return (
            <li
              key={id}
              tabIndex={0}
              onKeyDown={(event) => {
                if (!event.altKey) return
                if (event.key === "ArrowUp") {
                  event.preventDefault()
                  moveItem(index, index - 1)
                } else if (event.key === "ArrowDown") {
                  event.preventDefault()
                  moveItem(index, index + 1)
                }
              }}
              className={cn(
                "flex items-start gap-1.5 rounded-lg border bg-background p-1.5 text-xs outline-none transition-colors",
                "focus-visible:ring-2 focus-visible:ring-ring/60",
                isWrong && "border-destructive/60 bg-destructive/5",
                isActive && "border-primary/60 bg-primary/5 ring-1 ring-primary/30",
                draggingId === id && "border-primary/60 bg-accent/60 shadow-sm"
              )}
            >
              <button
                type="button"
                aria-label={`拖动第 ${index + 1} 步排序`}
                className="cursor-grab touch-none self-stretch rounded px-1.5 text-muted-foreground hover:bg-muted active:cursor-grabbing"
                onPointerDown={handlePointerDown(id)}
                onPointerMove={handlePointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                <GripVertical className="size-4" />
              </button>

              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold tabular-nums text-muted-foreground">
                {index + 1}
              </span>

              <div className="min-w-0 flex-1">
                <p className="leading-5 text-foreground">{step.text}</p>
                {showReasons ? (
                  <p className="mt-0.5 text-[10px] leading-4 text-muted-foreground">
                    依据：{step.reason}
                  </p>
                ) : null}
              </div>

              <div className="flex shrink-0 flex-col">
                <button
                  type="button"
                  aria-label={`上移第 ${index + 1} 步`}
                  disabled={index === 0}
                  onClick={() => moveItem(index, index - 1)}
                  className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30"
                >
                  <ChevronUp className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`下移第 ${index + 1} 步`}
                  disabled={index === order.length - 1}
                  onClick={() => moveItem(index, index + 1)}
                  className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30"
                >
                  <ChevronDown className="size-3.5" />
                </button>
              </div>
            </li>
          )
        })}
      </ol>

      {activeStep?.note ? (
        <p className="mt-2 rounded-md bg-muted px-2.5 py-2 text-[11px] leading-5 text-muted-foreground">
          第 {(playIndex ?? 0) + 1} 步：{activeStep.note}
        </p>
      ) : null}

      <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
        拖动左侧手柄或用上下箭头排序；聚焦某一行后按 Alt + ↑/↓ 也能移动。
      </p>

      <span role="status" aria-live="polite" className="sr-only">
        {announce}
      </span>
    </MathShell>
  )
}
