import type { AiPart } from "@/lib/ai-types"

export const LINEAR_PROMPT = "用交互图讲讲一次函数"
export const LINEAR_REPLY = "先观察 k 和 b 怎样改变直线，再根据两个已知点还原这条直线。拖动滑杆或用方向键微调。"
export const LINEAR_SOURCE = 'root = LinearExplorer("一次函数：从两点还原直线", 2, 1)'
export const MATH_STANDARD = "https://www.moe.gov.cn/srcsite/A26/s8001/202204/W020220420582346895190.pdf#page=67"
export const linearPart = { type: "openui", source: LINEAR_SOURCE } satisfies AiPart
export const OPENUI_EVENT = "novakit.openui"
export function isLinearPrompt(message: string) {
  return /一次函数|直线斜率|linear\s+function/i.test(message)
}
