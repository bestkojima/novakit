import type { MathBlock } from "@/lib/math/types"
import type { Surface } from "@/lib/surface/types"

export type TaskStatus = "pending" | "running" | "done" | "error"

export type AiPart =
  | { type: "text"; text: string }
  /** 数学互动块：题干 + 图示 + 作答都在组件内部闭环，不走 Markdown */
  | { type: "math"; block: MathBlock }
  /** 通用界面：A2UI 消息 / OpenUI 文本 / 配置文件最后都落成这一种形态 */
  | { type: "surface"; surface: Surface }
  | { type: "openui"; source: string }
  | {
      type: "reasoning"
      text: string
      running?: boolean
      /** 思考耗时（毫秒）。真实后端由服务端下发，本地 mock 由 provider 估算 */
      durationMs?: number
    }
  | {
      type: "chain-of-thought"
      steps: { title: string; detail: string }[]
    }
  | {
      type: "plan"
      items: { title: string; status: TaskStatus }[]
    }
  | {
      type: "task"
      items: { title: string; status: TaskStatus }[]
    }
  | {
      type: "tool"
      /** 同一张卡片的状态更新靠它：id 相同就原地替换，而不是再追加一张 */
      id?: string
      name: string
      input: string
      output?: string
      state: "running" | "done" | "error" | "interrupted"
      /** 工具输出的语言，给了才做语法高亮（shiki 支持的语言名） */
      language?: string
    }
  | {
      type: "confirmation"
      title: string
      description: string
      command: string
    }
  | {
      type: "terminal"
      command: string
      output: string
      state?: "done" | "error"
    }
  | {
      type: "stack-trace"
      error: string
      frames: { file: string; line: number; fn: string }[]
    }
  | {
      type: "test-results"
      tests: {
        name: string
        status: "passed" | "failed"
        message?: string
      }[]
    }
  | {
      type: "subagent"
      name: string
      task: string
      status: "running" | "done"
      result?: string
    }
  | {
      type: "context"
      items: { label: string; tokens: number }[]
      total: number
    }
  | {
      type: "sources"
      items: { title: string; url: string; description?: string }[]
    }
  | {
      type: "inline-citation"
      text: string
      citations: { label: string; source: string }[]
    }
  | {
      type: "file-tree"
      files: {
        path: string
        status: "added" | "modified" | "deleted"
      }[]
    }
  | {
      type: "queue"
      groups: {
        title: string
        items: { title: string; status: TaskStatus }[]
      }[]
    }
  | {
      type: "checkpoint"
      title: string
      description: string
      time: string
    }
  | { type: "suggestion"; items: string[] }
  | {
      type: "model-selector"
      selected: string
      options: { name: string; description: string }[]
    }
  | {
      type: "prompt-input"
      placeholder: string
      attachments: string[]
    }
