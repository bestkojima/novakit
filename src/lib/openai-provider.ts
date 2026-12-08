import type {
  ModelProvider,
  StreamChatOptions,
  StreamEvent,
} from "@/lib/mock-model-provider"
import type { ChatModelId, ReasoningEffort } from "@/lib/models"
import { providerConfig, type ProviderConfig } from "@/lib/provider-config"
import { TOOLS, runTool, type ToolCall } from "@/lib/tool-registry"

/**
 * OpenAI 兼容的流式实现，支持 function calling。
 *
 * 一轮对话的流程：
 *   1. POST {baseUrl}/chat/completions（带 tools 声明）
 *   2. 边收边吐：正文 delta / 思考 delta
 *   3. 流结束时若模型要调工具 → 逐个执行，把结果作为 role:"tool" 回传
 *   4. 再请求一次，模型基于工具结果继续写正文
 *
 * 工具执行默认走本地假实现（见 tool-registry），不会真的跑 shell。
 */

type OpenAIDelta = {
  content?: string | null
  reasoning_content?: string | null
  reasoning?: string | null
  tool_calls?: {
    index?: number
    id?: string
    function?: { name?: string; arguments?: string }
  }[]
}

type OpenAIChunk = {
  choices?: { delta?: OpenAIDelta; finish_reason?: string | null }[]
  error?: { message?: string }
}

type ParsedBlock = { done: true } | { done: false; chunk: OpenAIChunk }

type ChatMessage = {
  role: "user" | "assistant" | "tool"
  content: string
  tool_calls?: {
    id: string
    type: "function"
    function: { name: string; arguments: string }
  }[]
  tool_call_id?: string
}

/** 最多允许连续几轮工具调用，防止模型陷入死循环 */
const MAX_TOOL_ROUNDS = 3

export class OpenAICompatibleProvider implements ModelProvider {
  readonly id = "openai-compatible"
  private readonly config: ProviderConfig
  private readonly toolsEnabled: boolean

  constructor(config: ProviderConfig = providerConfig, toolsEnabled = true) {
    this.config = config
    this.toolsEnabled = toolsEnabled
  }

  get isConfigured() {
    return Boolean(this.config.baseUrl && this.config.apiKey)
  }

  async *streamChat({
    messages,
    model,
    signal,
    reasoningEffort,
  }: StreamChatOptions): AsyncIterable<StreamEvent> {
    if (!this.isConfigured) {
      throw new Error("未配置后端：请在 .env.local 里填写 VITE_LLM_BASE_URL 与 VITE_LLM_API_KEY")
    }

    const history: ChatMessage[] = messages.map((message) => ({
      role: message.role,
      content: message.content,
    }))
    // 后端不支持 tools 时会返回 400，这里降级一次并记住状态
    const state = { useTools: this.toolsEnabled }

    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const toolCalls = yield* this.streamRound(
        history,
        model,
        reasoningEffort,
        state,
        signal
      )

      if (toolCalls.length === 0) return

      history.push({
        role: "assistant",
        content: "",
        tool_calls: toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: call.args },
        })),
      })

      for (const call of toolCalls) {
        yield {
          type: "part",
          part: {
            type: "tool",
            id: call.id,
            name: call.name,
            input: formatArgs(call.args),
            state: "running",
          },
        }

        const result = await runTool(call.name, call.args)
        await delay(420, signal)

        yield {
          type: "part",
          part: {
            type: "tool",
            id: call.id,
            name: call.name,
            input: formatArgs(call.args),
            output: result.output,
            state: result.state,
            language: result.language,
          },
        }

        history.push({
          role: "tool",
          content: result.output,
          tool_call_id: call.id,
        })
      }
    }
  }

  /** 一轮请求：吐正文与思考，返回模型要求的工具调用 */
  private async *streamRound(
    history: ChatMessage[],
    model: ChatModelId,
    reasoningEffort: ReasoningEffort | undefined,
    state: { useTools: boolean },
    signal: AbortSignal | undefined
  ): AsyncGenerator<StreamEvent, ToolCall[]> {
    let response = await this.post(history, model, reasoningEffort, state.useTools, signal)

    // 后端不认 tools（400）就关掉工具再试一次
    if (!response.ok && response.status === 400 && state.useTools) {
      await response.body?.cancel().catch(() => {})
      state.useTools = false
      response = await this.post(history, model, reasoningEffort, false, signal)
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => "")
      throw new Error(
        `后端返回 ${response.status}${detail ? `：${detail.slice(0, 200)}` : ""}`
      )
    }

    if (!response.body) throw new Error("后端没有返回可读取的流")

    const reader = response.body.getReader()
    const decoder = new TextDecoder()

    let buffer = ""
    let streamDone = false

    // 思考：先攒着，正文开始或流结束时一次性发一张卡片
    let reasoning = ""
    let reasoningStartedAt = 0
    let reasoningFlushed = false

    // 工具调用：按 index 拼分片，arguments 是字符串流
    const slots = new Map<number, ToolCall>()

    const takeReasoning = (): StreamEvent | null => {
      if (!reasoning || reasoningFlushed) return null
      reasoningFlushed = true
      return {
        type: "part",
        part: {
          type: "reasoning",
          running: false,
          text: reasoning,
          durationMs: Math.max(600, Date.now() - reasoningStartedAt),
        },
      }
    }

    try {
      while (!streamDone) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n")

        let boundary = buffer.indexOf("\n\n")
        while (boundary !== -1) {
          const block = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary + 2)
          boundary = buffer.indexOf("\n\n")

          const parsed = parseBlock(block)
          if (!parsed) continue
          if (parsed.done) {
            streamDone = true
            break
          }

          if (parsed.chunk.error?.message) {
            throw new Error(parsed.chunk.error.message)
          }

          const delta = parsed.chunk.choices?.[0]?.delta
          if (!delta) continue

          for (const piece of delta.tool_calls ?? []) {
            const index = piece.index ?? 0
            const slot = slots.get(index) ?? { id: "", name: "", args: "" }
            if (piece.id) slot.id = piece.id
            if (piece.function?.name) slot.name += piece.function.name
            if (piece.function?.arguments) slot.args += piece.function.arguments
            slots.set(index, slot)
          }

          const reasoningDelta = delta.reasoning_content ?? delta.reasoning
          if (reasoningDelta) {
            if (!reasoningStartedAt) reasoningStartedAt = Date.now()
            reasoning += reasoningDelta
            continue
          }

          if (delta.content) {
            const reasoningEvent = takeReasoning()
            if (reasoningEvent) yield reasoningEvent
            yield { type: "text-delta", delta: delta.content }
          }
        }
      }

      const tail = takeReasoning()
      if (tail) yield tail
    } finally {
      try {
        await reader.cancel()
      } catch {
        // 流已结束或被中断
      }
    }

    return [...slots.values()]
      .filter((call) => call.name)
      .map((call, index) => ({
        ...call,
        id: call.id || `call_${Date.now()}_${index}`,
      }))
  }

  private post(
    history: ChatMessage[],
    model: ChatModelId,
    reasoningEffort: ReasoningEffort | undefined,
    useTools: boolean,
    signal: AbortSignal | undefined
  ) {
    return fetch(this.endpoint(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.config.apiKey}`,
      },
      body: JSON.stringify({
        model: this.config.model || model,
        messages: history,
        stream: true,
        ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
        ...(useTools ? { tools: TOOLS, tool_choice: "auto" } : {}),
      }),
      signal,
    })
  }

  private endpoint() {
    const base = this.config.baseUrl.replace(/\/+$/, "")
    return base.endsWith("/chat/completions")
      ? base
      : `${base}/chat/completions`
  }
}

/** 工具入参按 JSON 美化，解析不了就原样显示 */
function formatArgs(raw: string) {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

function delay(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"))
      return
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)

    function onAbort() {
      clearTimeout(timer)
      reject(new DOMException("Aborted", "AbortError"))
    }

    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

/** 从 `data: {...}` 里取出 JSON；不完整或非 data 行都返回 null */
function parseBlock(block: string): ParsedBlock | null {
  const payload = block
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("")

  if (!payload) return null
  if (payload === "[DONE]") return { done: true }

  try {
    return { done: false, chunk: JSON.parse(payload) as OpenAIChunk }
  } catch {
    return null
  }
}
