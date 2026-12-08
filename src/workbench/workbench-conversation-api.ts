export type WorkbenchConversationStatus = "queued" | "running" | "completed" | "failed"

export type WorkbenchConversationTurn = {
  id: string
  user: string
  assistant?: string | null
  status: WorkbenchConversationStatus
  tools: Array<{ id: string; label: string; status: "completed" | "failed"; summary: string }>
  error?: string | null
}

export type PendingConversationTurn = { id: string; content: string }

export class ConversationRequestError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export function conversationActive(turn: WorkbenchConversationTurn) {
  return turn.status === "queued" || turn.status === "running"
}

export function newTurnId() {
  return globalThis.crypto.randomUUID?.() ?? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

const base = (taskId: string) => `/workbench-api/tasks/${encodeURIComponent(taskId)}/conversation`
async function conversationRequest<T>(url: string, signal: AbortSignal, body?: PendingConversationTurn): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      signal,
      cache: "no-store",
      ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    })
  } catch (error) {
    if (signal.aborted) throw error
    throw new ConversationRequestError("连接不到任务对话服务。", 0)
  }

  if (!response.ok) {
    const value: { detail?: unknown } | null = await response.json().catch(() => null)
    const copy: Record<number, string> = { 400: "消息内容无效。", 404: "找不到这个任务。", 409: "任务状态有变化，请刷新对话后重试。", 422: "消息不符合长度或格式要求。" }
    const detail = value?.detail
    throw new ConversationRequestError(typeof detail === "string" && /[\u3400-\u9fff]/.test(detail)
      ? detail
      : copy[response.status] ?? `对话服务未确认请求（HTTP ${response.status}）。`, response.status)
  }

  try {
    return await response.json() as T
  } catch {
    throw new ConversationRequestError("对话服务返回的内容无法识别。", 0)
  }
}

export async function loadConversation(taskId: string, signal: AbortSignal) {
  const result = await conversationRequest<{ turns: WorkbenchConversationTurn[] }>(base(taskId), signal)
  if (!Array.isArray(result.turns)) throw new ConversationRequestError("对话服务返回的记录无效。", 0)
  return result.turns
}

export async function postConversationTurn(taskId: string, turn: PendingConversationTurn, signal: AbortSignal) {
  const result = await conversationRequest<WorkbenchConversationTurn>(`${base(taskId)}/turns`, signal, turn)
  if (result.id !== turn.id || !Array.isArray(result.tools)) throw new ConversationRequestError("未返回这条消息的有效回执。", 0)
  return result
}
