import type { NovaRunInput } from "@/lib/agui/provider"
import {
  getAiScenario,
  getScenarioReply,
  getShowcaseIntent,
  SHOWCASE_STEPS,
  type ScenarioId,
} from "@/lib/ai-scenarios"
import { isLinearPrompt } from "@/lib/lesson-catalog"
import type { AiPart } from "@/lib/ai-types"
import {
  getChatModel,
  type ChatModelId,
  type ReasoningEffort,
} from "@/lib/models"

export type ProviderMessage = {
  role: "user" | "assistant"
  content: string
}

export type StreamChatOptions = {
  novaRun?: NovaRunInput
  messages: ProviderMessage[]
  model: ChatModelId
  signal?: AbortSignal
  /** 思考强度；mock 不消费，真实 provider 会透传成 reasoning_effort */
  reasoningEffort?: ReasoningEffort
}

/**
 * provider 的输出。
 *
 * `key` 是「这条 part 在流里的身份」：同一个 key 后续只会以 `part-patch` 出现。
 * 有了它，UI 才能原地更新一张卡片（工具 running → done、surface 增量刷新），
 * 而不是每次变化都追加一张新的。
 */
export type StreamEvent =
  | { type: "text-delta"; delta: string }
  | { type: "part"; part: AiPart; trailing?: boolean; key?: string }
  | { type: "part-patch"; key: string; part: AiPart }

export interface ModelProvider {
  readonly id: string
  streamChat(options: StreamChatOptions): AsyncIterable<StreamEvent>
}

type MockProviderOptions = {
  firstTokenDelayMs?: number
  charsPerSecond?: number
  partDwellMs?: number
}

/**
 * 单条正文的时长上限。超过这个预算就自动加速，
 * 避免一条 800 字的回复把用户按在屏幕前等 20 秒。
 */
const TEXT_BUDGET_MS = 9000

/** part 全部出完后，与正文之间留的呼吸感 */
const PART_TO_TEXT_GAP_MS = 320

/**
 * 各类 part 的最短停留。卡片信息密度不同，给的阅读时间也不同：
 * 工具/终端要看清命令与输出，纯摘要类的队列、检查点可以快一点。
 */
const PART_DWELL_MS: Partial<Record<AiPart["type"], number>> = {
  reasoning: 560,
  "chain-of-thought": 620,
  tool: 520,
  terminal: 560,
  "test-results": 520,
  queue: 460,
  checkpoint: 420,
  plan: 460,
  task: 440,
  sources: 340,
  "file-tree": 440,
  context: 420,
  "inline-citation": 320,
  subagent: 460,
  confirmation: 720,
}

/**
 * reasoning 的思考耗时。
 * 真实后端由服务端下发；这里按文本长度估一个，让「Thought for x.xs」不是死值。
 * 数据里显式写了 durationMs 的（例如场景数据）优先。
 */
function withThinkTime(part: AiPart): AiPart {
  if (part.type !== "reasoning" || part.durationMs !== undefined) return part

  const characters = part.text.replace(/\s/g, "").length
  return {
    ...part,
    durationMs: Math.max(1200, Math.round(characters * 18)),
  }
}

/** 中文按字、英文按词、空白单独成块，其余符号逐个吐出 */
const STREAM_TOKEN_PATTERN =
  /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]|[A-Za-z0-9_]+|\s+|[^\s]/g

type Scenario =
  | "empty"
  | "error"
  | "keyboard"
  | "drawer"
  | "provider"
  | "composer"
  | "layout"
  | "continue"
  | "default"

/**
 * 本地模拟模型：
 * - 使用异步生成器逐个 token 返回内容，接口与真实流式模型一致
 * - 支持 AbortSignal，用于 Composer 的「停止生成」
 * - 根据用户输入、模型和对话历史生成不同长度的回复
 */
export class MockModelProvider implements ModelProvider {
  readonly id = "mock"

  private readonly firstTokenDelayMs?: number
  private readonly charsPerSecond?: number
  private readonly partDwellMs?: number

  constructor(options: MockProviderOptions = {}) {
    this.firstTokenDelayMs = options.firstTokenDelayMs
    this.charsPerSecond = options.charsPerSecond
    this.partDwellMs = options.partDwellMs
  }

  async *streamChat({
    messages,
    model,
    signal,
  }: StreamChatOptions): AsyncIterable<StreamEvent> {
    const lastUserMessage =
      [...messages].reverse().find((message) => message.role === "user")
        ?.content ?? ""

    // 先做提示词分类，再决定展示哪些 AI Elements。
    // 示例对话按「用户这句话在说什么」走脚本，而不是一次把所有组件倒出来。
    const showcaseIntent = getShowcaseIntent(lastUserMessage)
    const isShowcase = showcaseIntent !== null
    const showcaseStep = isShowcase ? SHOWCASE_STEPS[showcaseIntent] : null
    const matchedScenarios: ScenarioId[] = isShowcase
      ? []
      : isLinearPrompt(lastUserMessage)
        ? ["linear-explorer"]
        : classifyPrompt(lastUserMessage)
    const parts = showcaseStep
      ? showcaseStep.parts.filter((part) => part.type !== "text")
      : matchedScenarios.flatMap((scenario) =>
          (getAiScenario(scenario)?.assistantParts ?? []).filter(
            (part) => part.type !== "text"
          )
        )
    const reply = showcaseStep
      ? showcaseStep.reply
      : matchedScenarios.length
        ? matchedScenarios
            .map((scenario) => getScenarioReply(scenario))
            .filter(Boolean)
            .join("\n\n")
        : buildMockReply(lastUserMessage, messages, model)
    const modelConfig = getChatModel(model)
    const pacing = {
      firstTokenDelayMs:
        this.firstTokenDelayMs ?? modelConfig.pacing.firstTokenDelayMs,
      charsPerSecond: this.charsPerSecond ?? modelConfig.pacing.charsPerSecond,
      partDwellMs: this.partDwellMs ?? modelConfig.pacing.partDwellMs,
    }
    // 尊重系统的「减少动态效果」：节奏压到 1/4，只保留结构感
    const motionScale = prefersReducedMotion() ? 0.25 : 1

    // 首个 token 前的延迟，让 MessageBubble 的输入中动画有机会出现。
    await delay(pacing.firstTokenDelayMs * motionScale, signal)

    // 建议类 part 属于「回答之后」的追问，正文流完再下发。
    const leadingParts = parts.filter((part) => part.type !== "suggestion")
    const trailingParts = parts.filter((part) => part.type === "suggestion")

    // 先逐个下发结构化 part，模拟 Agent 的中间步骤。
    // 每一张卡片都按自己的信息密度停一下，而不是统一切 220ms 刷过去。
    for (const part of leadingParts) {
      if (signal?.aborted) throw abortError()

      yield { type: "part", part: withThinkTime(part) }
      await delay(
        Math.max(pacing.partDwellMs, PART_DWELL_MS[part.type] ?? 0) * motionScale,
        signal
      )
    }

    if (parts.length > 0) {
      await delay(PART_TO_TEXT_GAP_MS * motionScale, signal)
    }

    // 每字耗时：短回复不超过模型节奏，长回复被 TEXT_BUDGET_MS 兜住
    const msPerChar = Math.min(
      1000 / pacing.charsPerSecond,
      TEXT_BUDGET_MS / Math.max(reply.length, 1)
    )
    const tokens = reply.match(STREAM_TOKEN_PATTERN) ?? []
    let buffer = ""

    for (const token of tokens) {
      if (signal?.aborted) throw abortError()

      buffer += token

      // 攒到 2 个字再吐，避免每个字都触发一次 setState；换行与句末立即吐
      const shouldFlush =
        token === "\n" || buffer.length >= 2 || /[。！？，、；：]$/.test(buffer)
      if (!shouldFlush) continue

      const chunk = buffer
      buffer = ""
      yield { type: "text-delta", delta: chunk }
      await delay(chunkCost(chunk, msPerChar) * motionScale, signal)
    }

    if (buffer) {
      yield { type: "text-delta", delta: buffer }
    }

    for (const part of trailingParts) {
      if (signal?.aborted) throw abortError()

      yield { type: "part", part, trailing: true }
    }
  }
}

export const mockModelProvider = new MockModelProvider()

export function isAbortError(error: unknown) {
  return error instanceof Error && error.name === "AbortError"
}

function abortError() {
  const error = new Error("The mock stream was aborted")
  error.name = "AbortError"
  return error
}

function delay(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError())
      return
    }

    const onAbort = () => {
      globalThis.clearTimeout(timer)
      reject(abortError())
    }

    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)

    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

/**
 * 一个 chunk 该停多久：字数是基准，标点与换行额外加权。
 * 这样同样的速度下，句子之间会有自然的呼吸，而不是匀速刷屏。
 */
function chunkCost(chunk: string, msPerChar: number) {
  const visible = chunk.replace(/\s/g, "").length || 1
  let cost = visible * msPerChar

  if (chunk.includes("\n\n")) cost += 140
  else if (chunk.includes("\n")) cost += 90

  if (/[。！？…]/.test(chunk)) cost += 70
  else if (/[，、；：]/.test(chunk)) cost += 40

  if (chunk.includes("```")) cost += 120

  return Math.round(cost)
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
}

function classify(message: string): Scenario {
  const text = message.toLowerCase()

  if (/(空状态|空会话|empty|没有消息)/.test(text)) return "empty"
  if (/(错误|失败|重试|error|retry)/.test(text)) return "error"
  if (/(键盘|快捷键|enter|shift|输入法)/.test(text)) return "keyboard"
  if (/(右栏|右侧|详情|drawer|面板|sheet)/.test(text)) return "drawer"
  if (/(模型|provider|mock|模拟|流式)/.test(text)) return "provider"
  if (/(输入|发送|composer|气泡|消息|光标)/.test(text)) return "composer"
  if (/(结构|布局|三栏|resizable|宽度)/.test(text)) return "layout"
  if (/(继续|展开|详细一点|往下)/.test(text)) return "continue"

  return "default"
}

const SCENARIO_RULES: { id: ScenarioId; pattern: RegExp }[] = [
  {
    id: "inline-citation",
    pattern: /(行内引用|标注|citation)/i,
  },
  {
    id: "stack-trace",
    pattern: /(报错|错误|失败|堆栈|异常|trace|error)/i,
  },
  {
    id: "test-results",
    pattern: /(测试|test|用例|通过率)/i,
  },
  {
    id: "confirmation",
    pattern: /(确认|批准|拒绝|危险|删除前)/i,
  },
  {
    id: "terminal",
    pattern: /(终端|命令行|stdout|日志|输出)/i,
  },
  {
    id: "tool",
    pattern: /(工具|运行|执行命令|类型检查|tsc|tool)/i,
  },
  {
    id: "reasoning",
    pattern: /(分析|思考|推理|风险|判断|reasoning)/i,
  },
  {
    id: "chain-of-thought",
    pattern: /(步骤|过程|思路|怎么想|chain of thought)/i,
  },
  {
    id: "plan",
    pattern: /(计划|规划|路线图|实施|plan)/i,
  },
  {
    id: "task",
    pattern: /(任务|执行到|进度|task)/i,
  },
  {
    id: "subagent",
    pattern: /(子\s*agent|子代理|subagent|子任务)/i,
  },
  {
    id: "context",
    pattern: /(上下文|token|窗口|占用|context)/i,
  },
  {
    id: "sources",
    pattern: /(来源|参考|链接|sources?)/i,
  },
  {
    id: "file-tree",
    pattern: /(文件|目录|改动|diff|file tree)/i,
  },
  {
    id: "queue",
    pattern: /(队列|排队|待办|todo|queue)/i,
  },
  {
    id: "checkpoint",
    pattern: /(检查点|回退|恢复|checkpoint)/i,
  },
  {
    id: "suggestion",
    pattern: /(建议|提示词|开场|suggestion)/i,
  },
  {
    id: "model-selector",
    pattern: /(模型|思考强度|model selector)/i,
  },
  {
    id: "prompt-input",
    pattern: /(输入框|输入区|附件|发送按钮|prompt input)/i,
  },
  {
    id: "message",
    pattern: /(消息|气泡|复制|点赞|message)/i,
  },
  {
    id: "chat",
    pattern: /(线程|滚动|chat|会话)/i,
  },
]

function classifyPrompt(input: string) {
  const text = input.toLowerCase()
  const matches = SCENARIO_RULES.filter((rule) => rule.pattern.test(text)).map(
    (rule) => rule.id
  )

  return [...new Set(matches)].slice(0, 2)
}

function buildMockReply(
  input: string,
  messages: ProviderMessage[],
  model: ChatModelId
) {
  const scenario = classify(input)
  const base = buildScenarioReply(scenario, messages)

  if (model === "nova-2.0-mini") {
    return compact(base)
  }

  if (model === "nova-reasoning") {
    return `先按「目标 → 约束 → 取舍」推演一遍。\n\n${base}\n\n把上面的取舍收束成一句：${firstSentence(base)}`
  }

  return base
}

function buildScenarioReply(
  scenario: Scenario,
  messages: ProviderMessage[]
): string {
  switch (scenario) {
    case "empty":
      return `空状态不要只放一个「暂无消息」。它是用户第一次理解产品的地方。

建议分三层：
1. 一句说明当前会话能做什么，语气克制，不要喊口号。
2. 2–3 个可点击的起点，直接填入输入框，例如「检查空状态」「生成错误文案」。
3. 一个轻量的视觉锚点，比如 Nova 的头像或一个极简图标，不要用大面积插画挤压输入区。

错误态则要给出下一步：保留用户输入、提供重试按钮、说明是网络问题还是模型问题。`

    case "error":
      return `错误态的目标不是解释错误，而是让用户能继续。

我会保留三段信息：
1. 发生了什么：例如「连接中断，消息没有发送成功」。
2. 用户能做什么：一个主按钮「重试」，一个次要入口「复制原文」。
3. 系统在做什么：如果正在自动重连，用低干扰的 inline 状态提示，不要弹 toast 打断输入。

另外，失败消息不要从列表里消失，保留原文和重试入口，用户才不会重复输入。`

    case "keyboard":
      return `键盘操作建议按「输入 → 发送 → 导航」三层组织：

1. Enter 发送，Shift + Enter 换行，输入法组合状态下不触发发送。
2. Esc 关闭右侧 Drawer 或当前弹层。
3. ⌘/Ctrl + K 聚焦搜索，⌘/Ctrl + Enter 可以强制发送。
4. 消息列表里的操作按钮要能用 Tab 进入，不能只依赖悬停。

现有 Composer 已经处理了 Enter、Shift + Enter 和输入法组合，下一步可以把快捷键提示做成可发现的 tooltip。`

    case "drawer":
      return `右栏适合放「需要时查看」的信息，而不是第二条消息流。

我会分成四块：
1. 会话元信息：标题、模型、创建时间、消息数。
2. 参与者：用户、AI 助手，以及各自的角色。
3. 上下文标签：当前引用的文件、设计 token 或知识库条目。
4. 快捷操作：导出、分享、清空、删除。

默认收起，通过顶部按钮打开；移动端则用全宽 Sheet，避免和消息流抢空间。`

    case "provider":
      return `现在对话由 MockModelProvider 提供，它实现了和真实模型相同的流式接口。

核心只有三件事：
1. streamChat({ messages, model, signal }) 返回异步字符流。
2. 首个 token 前有延迟，所以能看到输入中的三点动画。
3. AbortSignal 被触发时立即停止，Composer 的「停止」按钮就是调用它。

不同模型会返回不同长度和节奏的回复，方便验证模型切换、自动滚动和停止生成。接真实后端时只需要替换 provider，消息组件不用改。`

    case "composer":
      return `输入区要同时满足「快速发送」和「长文本编辑」：

1. 默认一行，随内容自动增高，最大高度约 160px。
2. Enter 发送，Shift + Enter 换行，输入法组合时不要误发。
3. 发送后保持焦点，但流式输出期间把发送按钮替换成「停止」。
4. 附件、提及、模型选择放在同一行，避免增加第二排工具条。

现有 Composer 已经覆盖自动增高、键盘发送、模型切换和停止生成；下一步可以补附件 chip 和失败重试。`

    case "layout":
      return `当前三栏结构是合理的，关键是让三栏的职责不重叠。

1. 左栏负责「切换」：会话列表、搜索、新建。
2. 中栏负责「阅读和输入」：消息流与 Composer，保持最大宽度约 720–768px。
3. 右栏负责「查看和操作」：默认关闭，按需滑出。

左侧用 Resizable 保留 264–400px 的弹性，中间设置 480px 最小宽度，移动端把左栏收进 Sheet。这样桌面端有控制感，小屏也不会被三栏挤碎。`

    case "continue": {
      const previous = [...messages]
        .reverse()
        .find((message) => message.role === "assistant" && message.content)
        ?.content

      if (!previous) {
        return `可以继续。不过当前还没有上一条助手回复可以承接，先告诉我你想展开「结构」「状态」还是「交互」。`
      }

      const summary = firstSentence(previous)

      return `可以，沿着上一条继续展开。

上一条的核心是：${summary}

如果再往下走，我会优先补两个状态：
1. 新会话的空状态：给出可点击的起点，而不是空白。
2. 流式失败：保留原文、提供重试，并让停止按钮有明确的结束态。

这两个状态补齐后，界面就不只是静态稿，而是能承受真实使用的聊天产品。`
    }

    default:
      return `我先把这个问题拆成「结构、状态、手感」三层。

结构上，左侧负责切换会话，中间只承载当前对话，右侧按需展开详情。三栏不要同时争夺注意力。

状态上，至少覆盖空会话、加载历史、发送中、流式输出、停止生成和失败重试。状态齐了，界面才像真实产品。

手感上，输入框自动增高但设上限，发送后保持焦点，流式输出时把「停止」放在发送按钮的位置。

如果你愿意，可以继续告诉我你更想先打磨哪一层，我再往具体组件里落。`
  }
}

function compact(text: string) {
  const paragraphs = text.split(/\n\n+/)
  return paragraphs.slice(0, 2).join("\n\n")
}

function firstSentence(text: string) {
  const match = text.match(/^[^。！？\n]+[。！？]?/)
  return match?.[0] ?? text
}
