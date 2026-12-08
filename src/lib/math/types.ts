/**
 * 数学互动块的数据契约。
 *
 * 原则：图 = 参数（config），判定 = 纯函数（check.ts），模型只出题干和提示，
 * 不参与算答案。后续接 A2UI 时，这些 config 就是 catalog 里的组件 schema。
 */

export type Vec2 = { x: number; y: number }

/** 反馈方式：explore 不判对错，只给读数；on-submit 点检查才判；immediate 每次操作都判 */
export type MathMode = "explore" | "on-submit" | "immediate"

export type MathFeedback = {
  tone: "idle" | "ok" | "error" | "hint"
  text: string
}

export type SubmissionPayload = {
  blockId: string
  kind: MathBlock["kind"]
  /** 学生提交的东西：向量的 a+b 坐标，或排序后的 step id */
  value: unknown
  correct: boolean
  /** 第几次尝试，用于后台统计「错几次才做对」 */
  attempt: number
}

/** 向量 / 复平面：拖端点改向量，看分量、模长、数量积、夹角与合成 */
export type VectorTask = {
  a: Vec2
  b: Vec2
  /** 坐标轴半程，默认 5，即 x、y 都在 [-5, 5] */
  range?: number
  /** 吸附步长，默认 0.5；小学阶段建议 1 */
  step?: number
  /** 让学生把 a+b 拖到这个点（不给就是纯探索） */
  target?: Vec2
  /** 判定容差，默认 0.26，刚好容纳 0.5 吸附带来的偏差 */
  tolerance?: number
  /** 读数面板里显示哪些行，默认全开 */
  readout?: ("components" | "sum" | "dot" | "angle" | "magnitude")[]
}

/** 步骤链：把打乱的步骤排回正确顺序，可逐步播放讲解 */
export type StepItem = {
  id: string
  /** 这一步做了什么 */
  text: string
  /** 依据：定理 / 性质 / 运算律 */
  reason: string
  /** 逐步播放时这一句讲解 */
  note?: string
}

export type StepTask = {
  /** 展示顺序（已经打乱，学生要排回去） */
  steps: StepItem[]
  /** 正确顺序的 step id */
  answer: string[]
  /** 是否显示 reason 徽标，默认 true */
  showReasons?: boolean
}

export type VectorBlock = {
  kind: "vector"
  id: string
  prompt: string
  config: VectorTask
  mode?: MathMode
  /** 三级提示，点一次露一条 */
  hints?: string[]
}

export type StepBlock = {
  kind: "step"
  id: string
  prompt: string
  config: StepTask
  mode?: MathMode
  hints?: string[]
}

export type MathBlock = VectorBlock | StepBlock

export const MATH_KIND_LABEL: Record<MathBlock["kind"], string> = {
  vector: "向量 · 复平面",
  step: "推理步骤链",
}
