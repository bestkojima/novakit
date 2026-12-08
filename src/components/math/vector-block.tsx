import { useMemo, useRef, useState } from "react"
import { RotateCcw } from "lucide-react"

import { MathShell } from "@/components/math/math-shell"
import { Button } from "@/components/ui/button"
import {
  addVec,
  angleBetween,
  checkVectorTarget,
  clamp,
  dot,
  fmtNumber,
  fmtPoint,
  magnitude,
  scaleVec,
  snapTo,
} from "@/lib/math/check"
import type {
  MathFeedback,
  SubmissionPayload,
  Vec2,
  VectorBlock as VectorBlockData,
} from "@/lib/math/types"

/** 1 个坐标单位 = 32 个 SVG 单位，四周留 30 给刻度 */
const PAD = 30
const UNIT = 32

const COLOR = {
  a: { stroke: "stroke-sky-600 dark:stroke-sky-400", fill: "fill-sky-600 dark:fill-sky-400" },
  b: {
    stroke: "stroke-emerald-600 dark:stroke-emerald-400",
    fill: "fill-emerald-600 dark:fill-emerald-400",
  },
  sum: {
    stroke: "stroke-amber-600 dark:stroke-amber-400",
    fill: "fill-amber-600 dark:fill-amber-400",
  },
}

export function VectorBlock({
  block,
  onSubmit,
}: {
  block: VectorBlockData
  onSubmit?: (payload: SubmissionPayload) => void
}) {
  const { config } = block
  const range = config.range ?? 5
  const step = config.step ?? 0.5
  const tolerance = config.tolerance ?? 0.26
  const readout = config.readout ?? ["components", "sum", "dot", "angle", "magnitude"]

  const [vecA, setVecA] = useState<Vec2>(config.a)
  const [vecB, setVecB] = useState<Vec2>(config.b)
  const [showSum, setShowSum] = useState(true)
  const [showProjection, setShowProjection] = useState(false)
  const [focused, setFocused] = useState<"a" | "b" | null>(null)
  const [feedback, setFeedback] = useState<MathFeedback>({ tone: "idle", text: "" })
  const [attempt, setAttempt] = useState(0)

  const svgRef = useRef<SVGSVGElement | null>(null)
  const dragRef = useRef<"a" | "b" | null>(null)

  const size = PAD * 2 + range * 2 * UNIT
  const ticks = useMemo(
    () => Array.from({ length: range * 2 + 1 }, (_, index) => index - range),
    [range]
  )
  const sum = addVec(vecA, vecB)
  const angle = angleBetween(vecA, vecB)
  const projection = useMemo(() => {
    const lengthSq = dot(vecA, vecA)
    if (lengthSq < 1e-9) return null
    return scaleVec(vecA, dot(vecB, vecA) / lengthSq)
  }, [vecA, vecB])

  const toScreen = (point: Vec2) => ({
    x: PAD + (point.x + range) * UNIT,
    y: PAD + (range - point.y) * UNIT,
  })
  const origin = toScreen({ x: 0, y: 0 })

  function commit(which: "a" | "b", next: Vec2) {
    const bounded = {
      x: clamp(snapTo(next.x, step), -range, range),
      y: clamp(snapTo(next.y, step), -range, range),
    }
    const previous = which === "a" ? vecA : vecB
    if (bounded.x === previous.x && bounded.y === previous.y) return
    if (which === "a") setVecA(bounded)
    else setVecB(bounded)
    setFeedback({ tone: "idle", text: "" })
  }

  function handlePointerDown(which: "a" | "b") {
    return (event: React.PointerEvent<SVGGElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId)
      dragRef.current = which
      setFocused(which)
    }
  }

  function handlePointerMove(event: React.PointerEvent<SVGGElement>) {
    const which = dragRef.current
    const svg = svgRef.current
    if (!which || !svg) return

    // 正方形 viewBox + 默认 preserveAspectRatio：横纵缩放系数相同，一个比例就够
    const rect = svg.getBoundingClientRect()
    const scale = size / rect.width
    const x = ((event.clientX - rect.left) * scale - PAD) / UNIT - range
    const y = range - ((event.clientY - rect.top) * scale - PAD) / UNIT
    commit(which, { x, y })
  }

  function handleKeyDown(which: "a" | "b") {
    return (event: React.KeyboardEvent<SVGGElement>) => {
      const current = which === "a" ? vecA : vecB
      const delta = event.shiftKey ? 1 : step
      let next: Vec2 | null = null

      if (event.key === "ArrowLeft") next = { x: current.x - delta, y: current.y }
      else if (event.key === "ArrowRight") next = { x: current.x + delta, y: current.y }
      else if (event.key === "ArrowUp") next = { x: current.x, y: current.y + delta }
      else if (event.key === "ArrowDown") next = { x: current.x, y: current.y - delta }
      else if (event.key === "Home") next = which === "a" ? config.a : config.b

      if (!next) return
      event.preventDefault()
      commit(which, next)
    }
  }

  function handleCheck() {
    if (!config.target) return
    const result = checkVectorTarget(sum, config.target, tolerance)
    const nextAttempt = attempt + 1
    setAttempt(nextAttempt)
    setFeedback(
      result.correct
        ? { tone: "ok", text: `对了：a+b = ${fmtPoint(sum)}，正好落在目标点。` }
        : {
            tone: "error",
            text: `现在 a+b = ${fmtPoint(sum)}，目标 ${fmtPoint(config.target)}，相差 ${fmtNumber(result.distance)}。`,
          }
    )
    onSubmit?.({
      blockId: block.id,
      kind: "vector",
      value: sum,
      correct: result.correct,
      attempt: nextAttempt,
    })
  }

  function handleReset() {
    setVecA(config.a)
    setVecB(config.b)
    setFeedback({ tone: "idle", text: "" })
  }

  function renderVector(
    which: "a" | "b",
    vec: Vec2,
    color: (typeof COLOR)["a"],
    markerId: string
  ) {
    const tip = toScreen(vec)
    // 标签放在 60% 处再沿法线推 10，避开坐标轴刻度；白色描边保证压线也读得出
    const dx = tip.x - origin.x
    const dy = tip.y - origin.y
    const length = Math.hypot(dx, dy) || 1
    const labelX = origin.x + dx * 0.6 - (dy / length) * 11
    const labelY = origin.y + dy * 0.6 + (dx / length) * 11

    return (
      <g>
        <line
          x1={origin.x}
          y1={origin.y}
          x2={tip.x}
          y2={tip.y}
          strokeWidth={2.4}
          strokeLinecap="round"
          className={color.stroke}
          markerEnd={`url(#${markerId})`}
        />
        <text
          x={labelX}
          y={labelY}
          textAnchor="middle"
          dominantBaseline="middle"
          paintOrder="stroke"
          strokeWidth={3}
          className={`${color.fill} stroke-background text-[12px] font-semibold`}
        >
          {which}
        </text>
        <g
          tabIndex={0}
          role="button"
          aria-roledescription="可拖动端点"
          aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home"
          aria-label={`向量 ${which} 的终点，当前 ${fmtPoint(vec)}。方向键移动，按住 Shift 加大步长`}
          className="cursor-grab outline-none active:cursor-grabbing"
          onPointerDown={handlePointerDown(which)}
          onPointerMove={handlePointerMove}
          onPointerUp={() => (dragRef.current = null)}
          onPointerCancel={() => (dragRef.current = null)}
          onKeyDown={handleKeyDown(which)}
          onFocus={() => setFocused(which)}
          onBlur={() => setFocused(null)}
        >
          {focused === which ? (
            <circle
              cx={tip.x}
              cy={tip.y}
              r={13}
              fill="none"
              strokeWidth={1.2}
              strokeDasharray="3 3"
              className={color.stroke}
            />
          ) : null}
          <circle cx={tip.x} cy={tip.y} r={6} strokeWidth={2} className={`${color.fill} stroke-background`} />
          <circle cx={tip.x} cy={tip.y} r={18} fill="transparent" pointerEvents="all" />
        </g>
      </g>
    )
  }

  const sumTip = toScreen(sum)
  const projectionScreen = projection ? toScreen(projection) : null
  const vecBScreen = toScreen(vecB)

  return (
    <MathShell
      kindLabel="向量 · 复平面"
      prompt={block.prompt}
      hints={block.hints}
      feedback={feedback}
      actions={
        <>
          <Button
            variant={showSum ? "secondary" : "outline"}
            size="sm"
            aria-pressed={showSum}
            onClick={() => setShowSum((value) => !value)}
          >
            合成 a+b
          </Button>
          <Button
            variant={showProjection ? "secondary" : "outline"}
            size="sm"
            aria-pressed={showProjection}
            onClick={() => setShowProjection((value) => !value)}
          >
            数量积投影
          </Button>
          {config.target ? (
            <Button size="sm" onClick={handleCheck}>
              检查
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={handleReset}>
            <RotateCcw />
            重置
          </Button>
        </>
      }
    >
      <div className="mx-auto w-full max-w-[400px]">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${size} ${size}`}
          className="block w-full touch-none select-none"
          role="group"
          aria-label="平面直角坐标系，可拖动向量 a 与 b 的终点"
        >
          <defs>
            {(["a", "b", "sum"] as const).map((key) => (
              <marker
                key={key}
                id={`math-arrow-${key}`}
                viewBox="0 0 10 10"
                refX="10"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto"
              >
                <path d="M0,0 L10,5 L0,10 z" className={COLOR[key].fill} />
              </marker>
            ))}
          </defs>

          <g className="text-border" stroke="currentColor" strokeWidth={0.7}>
            {ticks.map((tick) => (
              <g key={`grid-${tick}`}>
                <line x1={PAD + (tick + range) * UNIT} y1={PAD} x2={PAD + (tick + range) * UNIT} y2={size - PAD} />
                <line x1={PAD} y1={PAD + (tick + range) * UNIT} x2={size - PAD} y2={PAD + (tick + range) * UNIT} />
              </g>
            ))}
          </g>

          <g className="text-foreground/60" stroke="currentColor" strokeWidth={1.3}>
            <line x1={PAD} y1={origin.y} x2={size - PAD} y2={origin.y} />
            <line x1={origin.x} y1={size - PAD} x2={origin.x} y2={PAD} />
            <path
              d={`M${size - PAD},${origin.y} l-6,-3.2 l0,6.4 z`}
              fill="currentColor"
              stroke="none"
            />
            <path
              d={`M${origin.x},${PAD} l-3.2,6 l6.4,0 z`}
              fill="currentColor"
              stroke="none"
            />
          </g>

          <g className="fill-muted-foreground text-[10px]">
            {ticks
              .filter((tick) => tick !== 0)
              .map((tick) => (
                <g key={`tick-${tick}`}>
                  <text x={PAD + (tick + range) * UNIT} y={origin.y + 13} textAnchor="middle">
                    {tick}
                  </text>
                  <text x={origin.x - 6} y={PAD + (range - tick) * UNIT + 3.5} textAnchor="end">
                    {tick}
                  </text>
                </g>
              ))}
            <text x={size - PAD + 4} y={origin.y - 6}>
              x
            </text>
            <text x={origin.x + 6} y={PAD - 4}>
              y
            </text>
          </g>

          {showProjection && projectionScreen ? (
            <g>
              <line
                x1={vecBScreen.x}
                y1={vecBScreen.y}
                x2={projectionScreen.x}
                y2={projectionScreen.y}
                className="text-muted-foreground"
                stroke="currentColor"
                strokeWidth={1}
                strokeDasharray="4 3"
              />
              <circle cx={projectionScreen.x} cy={projectionScreen.y} r={3} className="fill-muted-foreground" />
              <circle cx={origin.x} cy={origin.y} r={3} className="fill-foreground/70" />
            </g>
          ) : null}

          {showSum ? (
            <g>
              <line
                x1={toScreen(vecA).x}
                y1={toScreen(vecA).y}
                x2={sumTip.x}
                y2={sumTip.y}
                className={COLOR.b.stroke}
                strokeWidth={1.1}
                strokeDasharray="4 3"
                opacity={0.5}
              />
              <line
                x1={vecBScreen.x}
                y1={vecBScreen.y}
                x2={sumTip.x}
                y2={sumTip.y}
                className={COLOR.a.stroke}
                strokeWidth={1.1}
                strokeDasharray="4 3"
                opacity={0.5}
              />
              <line
                x1={origin.x}
                y1={origin.y}
                x2={sumTip.x}
                y2={sumTip.y}
                strokeWidth={2}
                strokeLinecap="round"
                className={COLOR.sum.stroke}
                markerEnd="url(#math-arrow-sum)"
              />
              <text
                x={sumTip.x + 9}
                y={sumTip.y - 9}
                paintOrder="stroke"
                strokeWidth={3}
                className={`${COLOR.sum.fill} stroke-background text-[12px] font-semibold`}
              >
                a+b
              </text>
            </g>
          ) : null}

          {renderVector("b", vecB, COLOR.b, "math-arrow-b")}
          {renderVector("a", vecA, COLOR.a, "math-arrow-a")}
        </svg>
      </div>

      <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
        {readout.includes("components") ? (
          <>
            <div className="inline-flex items-baseline gap-1.5">
              <dt className="text-muted-foreground">a</dt>
              <dd className="font-medium">{fmtPoint(vecA)}</dd>
            </div>
            <div className="inline-flex items-baseline gap-1.5">
              <dt className="text-muted-foreground">b</dt>
              <dd className="font-medium">{fmtPoint(vecB)}</dd>
            </div>
          </>
        ) : null}
        {readout.includes("sum") ? (
          <div className="inline-flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">a+b</dt>
            <dd className="font-medium text-amber-700 dark:text-amber-300">{fmtPoint(sum)}</dd>
          </div>
        ) : null}
        {readout.includes("magnitude") ? (
          <div className="inline-flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">|a|</dt>
            <dd className="font-medium">{fmtNumber(magnitude(vecA))}</dd>
          </div>
        ) : null}
        {readout.includes("dot") ? (
          <div className="inline-flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">a·b</dt>
            <dd className="font-medium">{fmtNumber(dot(vecA, vecB))}</dd>
          </div>
        ) : null}
        {readout.includes("angle") ? (
          <div className="inline-flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">夹角</dt>
            <dd className="font-medium">{angle === null ? "—" : `${fmtNumber(angle, 1)}°`}</dd>
          </div>
        ) : null}
      </dl>

      <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
        拖动端点，或聚焦后用方向键移动（Shift 加大步长，Home 回位）。
      </p>
    </MathShell>
  )
}
