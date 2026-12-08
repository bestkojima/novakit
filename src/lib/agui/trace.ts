import type { AguiEvent } from "./types"

/**
 * 轨迹：一次 run 的事件记录，一行一个事件（JSONL）。
 *
 * 为什么是 JSONL 而不是一个大数组：
 *   - 可以 `tail -f` 实时看，也可以直接 diff 两次运行
 *   - 中途崩了，已写出的部分仍然是合法记录
 *   - 一行读失败只丢一条，不会整份报废
 *
 * 回放时把它包成 SSE 字节流，交给 `parseAguiEventStream` —— 和真后端走同一段解析，
 * 所以「不用起后端」并不等于「绕过了协议层」。
 */
export type TraceStreamOptions = {
  /** 静态轨迹地址，例如 /traces/plan.jsonl */
  url: string
  signal?: AbortSignal
  /** 倍速回放：2 表示两倍速。只影响按 timestamp 还原的节奏 */
  speed?: number
  /** 单条最短间隔：太密会糊成一帧，看不出是流 */
  minGapMs?: number
  /** 单条最长间隔：真轨迹里的长思考不该把演示卡住 */
  maxGapMs?: number
}

const DEFAULT_MIN_GAP = 8
const DEFAULT_MAX_GAP = 600

/** 解析一份 JSONL 轨迹。空行与 `#` 开头当注释，坏行跳过而不是整份失败 */
export function parseJsonlEvents(text: string): AguiEvent[] {
  const events: AguiEvent[] = []

  for (const line of text.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue

    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (!parsed || typeof parsed !== "object") continue
      const { type } = parsed as { type?: unknown }
      if (typeof type !== "string") continue
      events.push(parsed as AguiEvent)
    } catch {
      // 一行脏数据不该让整份轨迹作废
    }
  }

  return events
}

/** 把事件写成 JSONL，顺带补上 `seq` 与 `timestamp`（已有则保留） */
export function toJsonl(
  events: AguiEvent[],
  options: { startAt?: number; stepMs?: number } = {}
): string {
  const startAt = options.startAt ?? Date.UTC(2026, 0, 1)
  const step = options.stepMs ?? 40

  const lines = events.map((event, index) =>
    JSON.stringify({
      seq: index + 1,
      timestamp: startAt + index * step,
      ...event,
    })
  )

  return `${lines.join("\n")}\n`
}

/**
 * 检查一份轨迹是否自洽。
 *
 * 返回问题列表，空数组表示没问题。只做「结构上说不通」的检查，
 * 不校验业务语义 —— 那属于 reducer 的活。
 */
export function validateTrace(events: AguiEvent[]): string[] {
  const problems: string[] = []
  if (events.length === 0) {
    problems.push("轨迹为空")
    return problems
  }

  const first = events[0]
  if (first.type !== "RUN_STARTED") {
    problems.push(`首条应为 RUN_STARTED，实际是 ${first.type}`)
  }

  const last = events[events.length - 1]
  if (last.type !== "RUN_FINISHED" && last.type !== "RUN_ERROR") {
    problems.push(`末条应为 RUN_FINISHED / RUN_ERROR，实际是 ${last.type}`)
  }

  // START / END 必须配对，否则 reducer 会留下永远 running 的卡片
  const open = new Set<string>()
  for (const event of events) {
    switch (event.type) {
      case "TEXT_MESSAGE_START":
        open.add(`text:${event.messageId}`)
        break
      case "TEXT_MESSAGE_END":
        open.delete(`text:${event.messageId}`)
        break
      case "TOOL_CALL_START":
        open.add(`tool:${event.toolCallId}`)
        break
      case "TOOL_CALL_END":
        open.delete(`tool:${event.toolCallId}`)
        break
      case "REASONING_MESSAGE_START":
        open.add(`reasoning:${event.messageId}`)
        break
      case "REASONING_MESSAGE_END":
        open.delete(`reasoning:${event.messageId}`)
        break
      default:
        break
    }
  }
  for (const key of open) problems.push(`${key} 有 START 但没有对应的 END`)

  return problems
}

function sleep(ms: number, signal?: AbortSignal) {
  if (ms <= 0) return Promise.resolve()

  return new Promise<void>((resolve) => {
    const timer = setTimeout(done, ms)
    function done() {
      clearTimeout(timer)
      signal?.removeEventListener("abort", done)
      resolve()
    }
    signal?.addEventListener("abort", done, { once: true })
  })
}

/** 两条事件之间该停多久 */
function gapFor(
  previous: AguiEvent | undefined,
  next: AguiEvent,
  options: Required<Pick<TraceStreamOptions, "speed" | "minGapMs" | "maxGapMs">>
) {
  // 第一条不等：等的话会先看到一片空白
  if (!previous) return 0

  const from = previous.timestamp
  const to = next.timestamp
  if (typeof from !== "number" || typeof to !== "number") return options.minGapMs

  const delta = Math.max(0, to - from) / options.speed
  return Math.min(options.maxGapMs, Math.max(options.minGapMs, delta))
}

/**
 * 读一份轨迹，包成 SSE 字节流。
 *
 * `pull` 里 await 间隔，天然形成背压：消费方读得慢，这里就吐得慢，
 * 不会把整份轨迹一口气灌进内存队列。
 */
export async function openTraceStream({
  url,
  signal,
  speed = 1,
  minGapMs = DEFAULT_MIN_GAP,
  maxGapMs = DEFAULT_MAX_GAP,
}: TraceStreamOptions): Promise<ReadableStream<Uint8Array>> {
  const response = await fetch(url, {
    headers: { Accept: "application/x-ndjson, text/plain, application/json" },
    signal,
  })

  if (!response.ok) {
    throw new Error(
      `轨迹读取失败（${response.status}）：${url}。先跑 npm run agui:traces 生成。`
    )
  }

  const events = parseJsonlEvents(await response.text())
  if (events.length === 0) throw new Error(`轨迹里没有可用事件：${url}`)

  const pace = { speed, minGapMs, maxGapMs }
  const encoder = new TextEncoder()
  let index = 0

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (signal?.aborted || index >= events.length) {
        controller.close()
        return
      }

      const event = events[index]
      const gap = gapFor(index > 0 ? events[index - 1] : undefined, event, pace)
      index += 1

      if (gap > 0) {
        await sleep(gap, signal)
        if (signal?.aborted) {
          controller.close()
          return
        }
      }

      controller.enqueue(
        encoder.encode(`id: ${index}\ndata: ${JSON.stringify(event)}\n\n`)
      )
    },
  })
}
