const PREFIX = "/workbench-api"

export type WorkbenchStatus = "queued" | "running" | "completed" | "failed"
export type ReviewDecision = "approved" | "changes_requested"
export type WorkbenchProject = { id: string; name: string }
export type WorkbenchTask = {
  id: string
  projectId: string
  title: string
  status: WorkbenchStatus | "idle"
}
export type WorkbenchStep = { label: string; status: string; detail?: string }
export type WorkbenchRun = {
  id: string
  prompt: string
  status: WorkbenchStatus
  steps: WorkbenchStep[]
  logs: string[]
  artifact?: { path: string; before: string; after: string } | null
  review?: ReviewDecision | null
  reviewNote?: string | null
}
export type WorkbenchThread = WorkbenchTask & { runs: WorkbenchRun[] }

export function isRunActive(status?: WorkbenchStatus | "idle") {
  return status === "queued" || status === "running"
}

const encode = encodeURIComponent
const taskPath = (id: string) => `/tasks/${encode(id)}`

async function request<T>(path: string, options: { post?: object; signal?: AbortSignal } = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(PREFIX + path, {
      signal: options.signal,
      ...(options.post
        ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.post) }
        : {}),
    })
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw new Error("连接不到工作台服务，请检查本地后端是否已启动。")
  }
  if (!response.ok) {
    const errorBody: { detail?: unknown } | null = await response.json().catch(() => null)
    if (typeof errorBody?.detail === "string" && /[\u3400-\u9fff]/.test(errorBody.detail)) {
      throw new Error(errorBody.detail)
    }
    const reason: Record<number, string> = {
      400: "输入不符合要求，请检查后重试。",
      401: "工作台身份校验失败。",
      403: "没有访问该工作台资源的权限。",
      404: "找不到工作台资源，请刷新列表。",
      409: "当前状态不允许进行此操作，请刷新后重试。",
      422: "输入不符合要求，请检查内容长度后重试。",
    }
    throw new Error(reason[response.status] ?? `工作台服务不可用（HTTP ${response.status}），请稍后重试。`)
  }
  try {
    return await response.json() as T
  } catch {
    throw new Error("工作台未收到有效响应，请检查本地 API 代理是否启用。")
  }
}

export const workbenchApi = {
  projects: (signal?: AbortSignal) => request<{ projects: WorkbenchProject[] }>("/projects", { signal }),
  createProject: (name: string) => request<WorkbenchProject>("/projects", { post: { name } }),
  tasks: (projectId: string, signal?: AbortSignal) =>
    request<{ tasks: WorkbenchTask[] }>(`/projects/${encode(projectId)}/tasks`, { signal }),
  createTask: (projectId: string, title: string) =>
    request<WorkbenchTask>(`/projects/${encode(projectId)}/tasks`, { post: { title } }),
  task: (taskId: string, signal?: AbortSignal) => request<WorkbenchThread>(taskPath(taskId), { signal }),
  start: (taskId: string, prompt: string) =>
    request<WorkbenchRun>(`${taskPath(taskId)}/runs`, { post: { prompt } }),
  review: (taskId: string, runId: string, decision: ReviewDecision, note?: string) =>
    request<WorkbenchRun>(`${taskPath(taskId)}/runs/${encode(runId)}/review`, { post: { decision, note } }),
}
