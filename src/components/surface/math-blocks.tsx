import { StepBlock } from "@/components/math/step-block"
import { VectorBlock } from "@/components/math/vector-block"
import type { StepTask, VectorTask } from "@/lib/math/types"
import { MANIFESTS } from "@/lib/surface/manifests"
import { list, str } from "@/lib/surface/schema"
import { bindRender } from "@/lib/surface/types"
import type { JsonValue } from "@/lib/surface/types"

/**
 * 数学块在通用接口里的注册项。
 *
 * 组件本身早就写好了（vector-block / step-block），这里只做两件事：
 * 1. 把 surface 的 props 折成 MathBlock；
 * 2. 把学生提交的答案变成一个结构化动作回传给 agent，而不是拼一句中文。
 *
 * schema 全在 manifests.ts，所以这两个文件里看不到重复的 props 声明。
 */

function hintsOf(props: Record<string, JsonValue | undefined>): string[] {
  return list(props, "hints").filter((item): item is string => typeof item === "string")
}

export const MathVector = bindRender(MANIFESTS.MathVector, ({ node, props, emit }) => (
  <VectorBlock
    block={{
      kind: "vector",
      id: str(props, "blockId", node.id),
      prompt: str(props, "prompt"),
      config: (props.config ?? { a: { x: 0, y: 0 }, b: { x: 0, y: 0 } }) as unknown as VectorTask,
      hints: hintsOf(props),
    }}
    onSubmit={(payload) =>
      emit("math.submit", {
        blockId: payload.blockId,
        value: payload.value as JsonValue,
        correct: payload.correct,
        attempt: payload.attempt,
      })
    }
  />
))

export const MathStep = bindRender(MANIFESTS.MathStep, ({ node, props, emit }) => (
  <StepBlock
    block={{
      kind: "step",
      id: str(props, "blockId", node.id),
      prompt: str(props, "prompt"),
      config: (props.config ?? { steps: [], answer: [] }) as unknown as StepTask,
      hints: hintsOf(props),
    }}
    onSubmit={(payload) =>
      emit("math.submit", {
        blockId: payload.blockId,
        value: payload.value as JsonValue,
        correct: payload.correct,
        attempt: payload.attempt,
      })
    }
  />
))
