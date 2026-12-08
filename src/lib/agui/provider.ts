import type {
  ModelProvider,
  StreamChatOptions,
  StreamEvent,
} from "@/lib/mock-model-provider"

import { createAguiReducer } from "./reducer"
import { openAguiEventStream, parseAguiEventStream } from "./sse"
import { openTraceStream } from "./trace"
import type { AguiEvent } from "./types"

export type NovaRunInput = {
  threadId: string
  runId: string
  messageId: string
  retryOfRunId?: string
  onStarted: () => void
}

export type NovaRunStatus = {
  runId: string
  threadId: string
  messageId: string
  status: "running" | "completed" | "failed"
  content: string
  retryable: boolean
}

export type AguiProviderOptions = {
  /** 真后端：POST RunAgentInput，读回 text/event-stream */
  url?: string
  /** 轨迹回放：一份静态 JSONL，按记录里的节奏吐成 SSE 字节流 */
  trace?: string
  /** 会话 id。同一条 thread 的多轮对话共用一个 threadId，后端据此找回上下文 */
  threadId?: string
  /** 轨迹回放倍速，2 = 两倍速 */
  speed?: number
}

function makeId(prefix: string) {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
}

/**
 * 把 AG-UI 接成 `ModelProvider`。
 *
 * 两种数据源，一条解析路径：
 *
 *   url    真后端    → openAguiEventStream → parseAguiEventStream
 *   trace  轨迹文件  → openTraceStream     → parseAguiEventStream
 *
 * 界面完全不知道背后是哪一种 —— 它拿到的形状和 mock 一致。
 * 事件 → part 的映射全在 `reducer`，所以「协议细节」和「怎么渲染」之间没有第二份逻辑。
 */
export class AguiProvider implements ModelProvider {
  readonly id: string

  private readonly url?: string
  private readonly trace?: string
  private readonly speed?: number
  private threadId: string

  constructor(options: AguiProviderOptions | string) {
    const config = typeof options === "string" ? { url: options } : options

    if (!config.url && !config.trace) {
      throw new Error("AguiProvider 需要 url 或 trace 之一")
    }

    this.url = config.url
    this.trace = config.trace
    this.speed = config.speed
    this.threadId = config.threadId ?? makeId("thread")
    this.id = config.trace ? "agui-trace" : "agui"
  }

  /** 换会话（点「新对话」）时调一次，让后端区分上下文 */
  resetThread(threadId = makeId("thread")) {
    this.threadId = threadId
  }

  get currentThreadId() {
    return this.threadId
  }

  get canProbeNovaKit() {
    return this.url === "/agui/agent" && !this.trace
  }

  async usesNovaKit(signal: AbortSignal) {
    if (!this.canProbeNovaKit) return false
    const response = await fetch("/agui/capabilities", { signal, redirect: "error" })
    if (response.status === 404 || (response.ok && !response.headers.get("content-type")?.includes("application/json"))) return false
    if (!response.ok) throw new Error("未能确认 NovaKit 运行模式")
    const value: unknown = await response.json()
    return typeof value === "object" && value !== null && "historyMode" in value && value.historyMode === "server"
  }

  async getNovaRun(run: NovaRunInput, signal?: AbortSignal): Promise<NovaRunStatus | null> {
    if (!this.canProbeNovaKit) return null
    const response = await fetch("/agui/runs/" + encodeURIComponent(run.runId), { signal, redirect: "error" })
    if (!response.ok) return null
    const s = await response.json() as Partial<NovaRunStatus> | null
    if (!s || s.runId !== run.runId || s.threadId !== run.threadId || s.messageId !== run.messageId ||
      typeof s.content !== "string" || typeof s.retryable !== "boolean" ||
      (s.status !== "running" && s.status !== "completed" && s.status !== "failed")) return null
    return { runId: s.runId, threadId: s.threadId, messageId: s.messageId, status: s.status, content: s.content, retryable: s.retryable }
  }

  async *streamChat({
    messages,
    model,
    signal,
    novaRun,
  }: StreamChatOptions): AsyncIterable<StreamEvent> {
    const reducer = createAguiReducer()

    const stream = this.trace
      ? await openTraceStream({ url: this.trace, signal, speed: this.speed })
      : await openAguiEventStream({
          url: this.url as string,
          signal,
          headers: novaRun ? { "Idempotency-Key": novaRun.runId } : undefined,
          body: {
            threadId: novaRun?.threadId ?? this.threadId,
            runId: novaRun?.runId ?? makeId("run"),
            messages: novaRun ? [{ id: novaRun.messageId, role: "user", content: messages.at(-1)?.content ?? "" }] : messages.map((message, index) => ({
              id: `msg-${index}`,
              role: message.role,
              content: message.content,
            })),
            tools: [],
            context: [],
            state: {},
            // 模型选择这类「不影响协议、但后端要知道」的参数走这里
            forwardedProps: novaRun
              ? { mode: "default", ...(novaRun.retryOfRunId ? { retryOfRunId: novaRun.retryOfRunId } : {}) }
              : { model },
          },
        })

    let lastSequence = -1
    for await (const event of parseAguiEventStream(stream)) {
      signal?.throwIfAborted()
      if (novaRun) {
        const transport = event as AguiEvent & { runId?: string; threadId?: string; seq?: number }
        if (transport.runId !== novaRun.runId || transport.threadId !== novaRun.threadId ||
          !Number.isInteger(transport.seq) || transport.seq! <= lastSequence) continue
        lastSequence = transport.seq!
        if (event.type === "RUN_STARTED") novaRun.onStarted()
      }
      // RUN_ERROR 是流内错误：reducer 不管它，直接抛给界面显示
      if (event.type === "RUN_ERROR") {
        throw new Error(event.message || "AG-UI 运行失败")
      }

      // 一条事件可能展开成多个 UI 更新（例如 STATE_SNAPSHOT），必须全部吐出
      for (const out of reducer.push(event)) yield out
      if (event.type === "RUN_FINISHED") return
    }

    signal?.throwIfAborted()
    throw new Error("AG-UI 连接提前中断，没有收到运行结束事件。请重试。")
  }
}
