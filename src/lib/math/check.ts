import type { Vec2 } from "@/lib/math/types"

/** 浮点比较：吸附到 0.5 会带来 1e-16 级误差，统一走这里 */
export function approx(a: number, b: number, eps = 1e-9) {
  return Math.abs(a - b) <= eps
}

export function addVec(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y }
}

export function subVec(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y }
}

export function scaleVec(a: Vec2, k: number): Vec2 {
  return { x: a.x * k, y: a.y * k }
}

export function dot(a: Vec2, b: Vec2) {
  return a.x * b.x + a.y * b.y
}

export function magnitude(a: Vec2) {
  return Math.hypot(a.x, a.y)
}

/** 夹角（度）。零向量没有方向，返回 null 而不是 NaN —— 面板要显示「—」 */
export function angleBetween(a: Vec2, b: Vec2): number | null {
  const la = magnitude(a)
  const lb = magnitude(b)
  if (la < 1e-9 || lb < 1e-9) return null
  const cos = Math.min(1, Math.max(-1, dot(a, b) / (la * lb)))
  return (Math.acos(cos) * 180) / Math.PI
}

export function snapTo(value: number, step: number) {
  if (step <= 0) return value
  return Math.round(value / step) * step
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

/** 数字显示：去掉 2.0 → 2，保留 1.5 → 1.5 */
export function fmtNumber(value: number, digits = 2) {
  const rounded = Number(value.toFixed(digits))
  return Object.is(rounded, -0) ? "0" : String(rounded)
}

export function fmtPoint(p: Vec2) {
  return `(${fmtNumber(p.x)}, ${fmtNumber(p.y)})`
}

export type PointCheck = { correct: boolean; distance: number }

export function checkVectorTarget(sum: Vec2, target: Vec2, tolerance = 0.26): PointCheck {
  const distance = magnitude(subVec(sum, target))
  return { correct: distance <= tolerance, distance }
}

export type OrderCheck = {
  correct: boolean
  /** 位置不对的下标，空数组即全对 */
  wrong: number[]
  /** 第一个出错的位置，-1 表示没有错 */
  firstWrong: number
}

export function checkOrder(order: string[], answer: string[]): OrderCheck {
  const wrong: number[] = []
  const length = Math.min(order.length, answer.length)
  for (let i = 0; i < length; i += 1) {
    if (order[i] !== answer[i]) wrong.push(i)
  }
  if (order.length !== answer.length) {
    for (let i = length; i < order.length; i += 1) wrong.push(i)
  }
  return { correct: wrong.length === 0, wrong, firstWrong: wrong[0] ?? -1 }
}
