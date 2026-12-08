import {
  ChainOfThought,
  Checkpoint,
  Confirmation,
  Context,
  FileTree,
  InlineCitation,
  ModelSelector,
  Plan,
  PromptInputDemo,
  Queue,
  Reasoning,
  Sources,
  StackTrace,
  Subagent,
  SuggestionList,
  Task,
  Terminal,
  TestResults,
  Tool,
} from "@/components/ai/ai-elements"
import { OpenuiLesson } from "@/components/generative/openui-lesson"
import { Markdown } from "@/components/markdown"
import { MathBlockView } from "@/components/math/math-block-view"
import type { AiPart } from "@/lib/ai-types"
import { surfaceActionToUserMessage } from "@/lib/surface/agui"
import { SurfaceView } from "@/lib/surface/render"

/**
 * onAction：消息内组件的真实反馈入口。
 * 点建议、点批准/拒绝都会变成一句用户消息，交给上层继续对话。
 */
export function AiPartView({
  part,
  onAction,
}: {
  part: AiPart
  onAction?: (text: string) => void
}) {
  switch (part.type) {
    case "text":
      return <Markdown>{part.text}</Markdown>

    case "math":
      return <MathBlockView block={part.block} />

    case "openui":
      return <OpenuiLesson source={part.source} />
    case "surface":
      return (
        <SurfaceView
          surface={part.surface}
          onAction={(action) => onAction?.(surfaceActionToUserMessage(action))}
        />
      )

    case "reasoning":
      return <Reasoning part={part} />

    case "chain-of-thought":
      return <ChainOfThought part={part} />

    case "plan":
      return <Plan part={part} />

    case "task":
      return <Task part={part} />

    case "tool":
      return <Tool part={part} />

    case "confirmation":
      return (
        <Confirmation
          part={part}
          onDecide={(decision) =>
            onAction?.(
              decision === "approved" ? "批准，按这个方案改" : "拒绝，先不改"
            )
          }
        />
      )

    case "terminal":
      return <Terminal part={part} />

    case "stack-trace":
      return <StackTrace part={part} />

    case "test-results":
      return <TestResults part={part} />

    case "subagent":
      return <Subagent part={part} />

    case "context":
      return <Context part={part} />

    case "sources":
      return <Sources part={part} />

    case "inline-citation":
      return <InlineCitation part={part} />

    case "file-tree":
      return <FileTree part={part} />

    case "queue":
      return <Queue part={part} />

    case "checkpoint":
      return <Checkpoint part={part} />

    case "suggestion":
      return <SuggestionList items={part.items} onSelect={onAction} />

    case "model-selector":
      return <ModelSelector part={part} />

    case "prompt-input":
      return <PromptInputDemo part={part} />

    default:
      return null
  }
}
