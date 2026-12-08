import { useId, useState } from "react"
import { createLibrary, defineComponent, Renderer } from "@openuidev/react-lang"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import { MATH_STANDARD } from "@/lib/lesson-catalog"

const ticks = [-6, -4, -2, 0, 2, 4, 6]
const sx = (x: number) => 170 + 22 * x
const sy = (y: number) => 142 - 18 * y

function LinearCard({ title, goalK, goalB }: { title: string; goalK: number; goalB: number }) {
  const id = useId()
  const [k, setK] = useState(1)
  const [b, setB] = useState(0)
  const [checked, setChecked] = useState(false)
  const [hint, setHint] = useState(false)
  const pass = k === goalK && b === goalB
  const goalY = 2 * goalK + goalB
  const xIntercept = k === 0 ? "—" : Number.isInteger(-b / k) ? String(-b / k) : `${Math.sign(k) * -b}/${Math.abs(k)}`
  const direction = k === 0 ? "此时是常函数，不是一次函数。" : k > 0 ? "从左往右上升。" : "从左往右下降。"
  return (
    <section aria-labelledby={id} className="my-2 w-full max-w-xl scroll-my-5 space-y-3 rounded-xl border bg-card p-3 text-card-foreground sm:space-y-4 sm:p-4">
      <header>
        <p className="text-xs font-medium text-muted-foreground">初中数学 · 函数与图象</p>
        <h2 id={id} className="mt-1 text-base font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">调整 k 和 b，让蓝线经过橙色两点： (0, {goalB}) 和 (2, {goalY})。</p>
      </header>
      <svg viewBox="0 0 340 284" className="block max-h-[min(52dvh,20rem)] w-full rounded-lg border bg-background" role="img" aria-label={`当前直线斜率 ${k}，纵截距 ${b}。目标点为 (0, ${goalB}) 和 (2, ${goalY})。`}>
        <defs><clipPath id={`${id}-plot`}><rect x="38" y="16" width="264" height="252" /></clipPath></defs>
        {ticks.map((t) => <g key={t} className="stroke-border"><line x1={sx(t)} y1={16} x2={sx(t)} y2={268} /><line x1={38} y1={sy(t)} x2={302} y2={sy(t)} /></g>)}
        <g className="stroke-muted-foreground"><line x1={38} y1={sy(0)} x2={302} y2={sy(0)} /><line x1={sx(0)} y1={16} x2={sx(0)} y2={268} /></g>
        <g className="fill-muted-foreground text-[11px]" aria-hidden="true">
          {ticks.filter((t) => t !== 0).map((t) => <g key={t}><text x={sx(t)} y={sy(0) + 14} textAnchor="middle">{t}</text><text x={sx(0) - 7} y={sy(t) - 4} textAnchor="end">{t}</text></g>)}
          <text x="310" y={sy(0) + 4}>x</text><text x={sx(0) + 6} y="14">y</text><text x={sx(0) - 7} y={sy(0) + 14} textAnchor="end">0</text>
        </g>
        <g clipPath={`url(#${id}-plot)`}>
          <line x1={sx(-6)} y1={sy(-6 * k + b)} x2={sx(6)} y2={sy(6 * k + b)} className="stroke-sky-600 dark:stroke-sky-400" strokeWidth="3" />
          <g className="fill-orange-500 stroke-background" strokeWidth="2"><circle cx={sx(0)} cy={sy(goalB)} r="6" /><circle cx={sx(2)} cy={sy(goalY)} r="6" /></g>
        </g>
      </svg>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm"><span className="block">斜率 k：{k}</span><input aria-label="斜率 k" className="w-full accent-sky-600" type="range" min="-3" max="3" step="1" value={k} onChange={(e) => { setK(Number(e.target.value)); setChecked(false) }} /></label>
        <label className="space-y-1 text-sm"><span className="block">截距 b：{b}</span><input aria-label="截距 b" className="w-full accent-sky-600" type="range" min="-3" max="3" step="1" value={b} onChange={(e) => { setB(Number(e.target.value)); setChecked(false) }} /></label>
      </div>
      <p className="text-sm" data-testid="linear-equation">y = {k}x {b < 0 ? "−" : "+"} {Math.abs(b)}；与 x 轴交点：{k !== 0 ? `(${xIntercept}, 0)` : b === 0 ? "整条 x 轴" : "无"}。{direction}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => setChecked(true)}>检查答案</Button>
        <Button type="button" size="sm" variant="outline" aria-expanded={hint} onClick={() => setHint(!hint)}>提示</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => { setK(1); setB(0); setChecked(false); setHint(false) }}>重置</Button>
      </div>
      {hint && <p className="text-sm text-muted-foreground">先看 x = 0 时的 y 值，再算 x 增加 2 时 y 变化了多少。</p>}
      <div role="status" className="text-sm">{checked ? (pass ? "正确，蓝线经过两个目标点。" : "还没同时经过两点，试试先调整截距 b。") : ""}</div>
      <a href={MATH_STANDARD} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground underline underline-offset-2">课程依据：义务教育数学课程标准（2022 年版）</a>
    </section>
  )
}

const schema = z.object({ title: z.string().min(1).max(80), goalK: z.number().int().min(-3).max(3), goalB: z.number().int().min(-3).max(3) })

const LinearExplorer = defineComponent({
  name: "LinearExplorer",
  description: "探究 y=kx+b 中的斜率、截距；挑战是让直线通过两个给定点。",
  props: schema,
  component: ({ props }) => {
    const result = schema.safeParse(props)
    if (!result.success || result.data.goalK === 0 || Math.abs(2 * result.data.goalK + result.data.goalB) > 6) {
      return <p className="text-sm text-muted-foreground">当前题目参数超出图示范围。</p>
    }
    return <LinearCard key={`${props.title}:${props.goalK}:${props.goalB}`} {...result.data} />
  },
})
const library = createLibrary({ root: "LinearExplorer", components: [LinearExplorer] })

function LessonRenderer({ source }: { source: string }) {
  const [hasError, setHasError] = useState(false)
  return hasError ? <p className="text-sm text-muted-foreground">这张互动卡暂时无法显示，请看文字解释。</p> : (
    <Renderer library={library} response={source} isStreaming={false} publishObservability={false} onError={(errors) => {
      if (errors.some((error) => error.severity !== "warning")) setHasError(true)
    }} />
  )
}

export function OpenuiLesson({ source }: { source: string }) {
  return <LessonRenderer key={source} source={source} />
}
