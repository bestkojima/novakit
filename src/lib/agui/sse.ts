import type { AguiEvent } from "./types"

/**
 * 浏览器侧的 AG-UI 传输层。
 *
 * 分成两半，是为了让「事件从哪来」可以换而「怎么解析」只有一份：
 *
 *   openAguiEventStream()   真后端：POST 一个 RunAgentInput，拿回 text/event-stream
 *   openTraceStream()       轨迹回放：读一份 JSONL 记录，包成同样的字节流（见 ./trace）
 *   parseAguiEventStream()  两者共用：字节流 → AguiEvent
 *
 * 为什么不用 EventSource：它只支持 GET，而 AG-UI 要把 messages / tools / state
 * 一起 POST 过去。所以这里直接读 `response.body`，按 SSE 规范自己切块。
 *
 * 与后端约定：
 *   - 每条事件一行 `data: {json}`
 *   - 可选的 `id: 序号`，用于断线续传（Last-Event-ID）
 *   - 以空行分隔事件，`[DONE]` 表示正常结束
 *   - 以 `:` 开头的行是心跳/注释，忽略
 */
export type AguiSseRequest = {
  url: string
  /** RunAgentInput：threadId / runId / messages / tools / context / state / forwardedProps */
  body: unknown
  signal?: AbortSignal
  headers?: Record<string, string>
  /** 拿到响应头时回调一次，便于 UI 区分「连不上」和「连上了但没内容」 */
  onOpen?: (info: { status: number }) => void
}

/** 发一次请求，只负责「拿到字节流」，不解析 */
export async function openAguiEventStream({
  url,
  body,
  signal,
  headers,
  onOpen,
}: AguiSseRequest): Promise<ReadableStream<Uint8Array>> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      ...headers,
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal,
  })

  if (!response.ok) {
    const detail = await response.text().catch(() => "")
    throw new Error(
      `AG-UI 后端返回 ${response.status}${detail ? `：${detail.slice(0, 200)}` : ""}`
    )
  }
  if (!response.body) {
    throw new Error("AG-UI 后端没有返回流式响应体（缺少 response.body）")
  }

  onOpen?.({ status: response.status })
  return response.body
}

/**
 * 把任意 SSE 字节流解析成 AG-UI 事件。
 *
 * 真后端和轨迹回放走的是同一个函数 —— 所以回放能测到半包、CRLF、脏数据、
 * 中途取消这些真实路径，而不是「假装走了 SSE」。
 */
export async function* parseAguiEventStream(
  stream: ReadableStream<Uint8Array>
): AsyncGenerator<AguiEvent> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let pendingCR = false

  function append(text: string, final = false) {
    if (!text && !final) return
    let chunk = (pendingCR ? "\r" : "") + text
    pendingCR = !final && chunk.endsWith("\r")
    if (pendingCR) chunk = chunk.slice(0, -1)
    buffer += chunk.replace(/\r\n?/g, "\n")
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      // Keep a trailing CR until the next byte chunk can complete CRLF.
      append(decoder.decode(value, { stream: true }))

      let cut = buffer.indexOf("\n\n")
      while (cut !== -1) {
        const block = buffer.slice(0, cut)
        buffer = buffer.slice(cut + 2)
        const event = parseSseBlock(block)
        if (event) yield event
        cut = buffer.indexOf("\n\n")
      }
    }

    // 最后一块可能没有结尾空行（后端直接 end 了），补一次
    append(decoder.decode(), true)
    const tail = parseSseBlock(buffer)
    if (tail) yield tail
  } finally {
    // 消费方 break / 抛错时也要断开连接，否则后端会继续生成（白烧 token）
    await reader.cancel().catch(() => {})
  }
}

/** 便捷组合：请求 + 解析。等价于 open 之后 parse */
export async function* streamAguiEvents(
  request: AguiSseRequest
): AsyncGenerator<AguiEvent> {
  yield* parseAguiEventStream(await openAguiEventStream(request))
}

/** 把一个 SSE 事件块解析成 AG-UI 事件；心跳、日志、半包都返回 null */
export function parseSseBlock(block: string): AguiEvent | null {
  const data: string[] = []

  for (const line of block.split("\n")) {
    if (!line || line.startsWith(":")) continue
    if (!line.startsWith("data:")) continue
    data.push(line.slice(5))
  }

  if (data.length === 0) return null

  const payload = data.join("\n").trim()
  if (!payload || payload === "[DONE]") return null

  try {
    const parsed: unknown = JSON.parse(payload)
    if (!parsed || typeof parsed !== "object") return null
    const { type } = parsed as { type?: unknown }
    if (typeof type !== "string") return null
    return parsed as AguiEvent
  } catch {
    // 一条脏数据不该打断整条流：丢掉，后续事件照常处理
    return null
  }
}
