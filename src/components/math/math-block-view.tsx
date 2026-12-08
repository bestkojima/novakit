import { StepBlock } from "@/components/math/step-block"
import { VectorBlock } from "@/components/math/vector-block"
import type { MathBlock, SubmissionPayload } from "@/lib/math/types"

/** 数学块的注册表：以后每加一个组件，只在这里多一个 case */
export function MathBlockView({
  block,
  onSubmit,
}: {
  block: MathBlock
  onSubmit?: (payload: SubmissionPayload) => void
}) {
  switch (block.kind) {
    case "vector":
      return <VectorBlock block={block} onSubmit={onSubmit} />
    case "step":
      return <StepBlock block={block} onSubmit={onSubmit} />
    default:
      return null
  }
}
