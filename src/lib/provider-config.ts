/**
 * OpenAI 兼容后端的连接配置。
 *
 * 现在 baseUrl / apiKey 都是空的 —— 也就是说默认走内置的 mock provider。
 * 旧版兼容配置仅用于无密钥的私有试验。VITE_ 变量会打进前端产物；
 * 不得填写真实凭据。实际部署使用同源 AG-UI 网关，凭据仅由服务端持有。
 */
export type ProviderConfig = {
  /** 形如 https://api.openai.com/v1，不要带 /chat/completions */
  baseUrl: string
  apiKey: string
  /** 留空则使用界面上选中的模型 id */
  model: string
}

// 用 `?? {}` 兜住 Node 环境（脚本里没有 import.meta.env）
const env = (import.meta.env ?? {}) as Record<string, string | undefined>

export const providerConfig: ProviderConfig = {
  baseUrl: (env.VITE_LLM_BASE_URL ?? "").trim(),
  apiKey: (env.VITE_LLM_API_KEY ?? "").trim(),
  model: (env.VITE_LLM_MODEL ?? "").trim(),
}

/** 两个必填项都非空才算配置好 */
export function isProviderConfigured(config: ProviderConfig = providerConfig) {
  return Boolean(config.baseUrl && config.apiKey)
}

/** 是否向模型声明工具；设 VITE_LLM_TOOLS=off 可关闭（后端不支持时会自动降级一次） */
export const toolsEnabled =
  (env.VITE_LLM_TOOLS ?? "").toLowerCase() !== "off"

/**
 * AG-UI 的两个数据源。
 *
 *   VITE_AGUI_URL=/agui/agent                   # 真后端（dev 走 vite proxy）
 *   VITE_AGUI_URL=http://127.0.0.1:8789/agent   # 真后端（直连）
 *   VITE_AGUI_TRACE=/traces/plan.jsonl          # 轨迹回放，静态文件，不用起后端
 *   VITE_AGUI_TRACE_SPEED=2                     # 回放倍速，默认 1
 *
 * 两个都不配就走 mock —— 留空是刻意的默认值：
 * 克隆下来 `npm run dev` 就能看到界面，不需要先起后端，也不需要先录轨迹。
 */
export const aguiConfig = {
  url: (env.VITE_AGUI_URL ?? "").trim(),
  trace: (env.VITE_AGUI_TRACE ?? "").trim(),
  speed: Number(env.VITE_AGUI_TRACE_SPEED ?? 1) || 1,
}

export type AguiRuntime = {
  /** trace = 读静态轨迹；http = 连真后端；null = 不走 AG-UI */
  source: "trace" | "http" | null
  url: string
  trace: string
  speed: number
}

/**
 * 当前该用哪一档。
 *
 * 除了 `.env` 文件，地址栏也能直接覆盖 —— 这一条是刻意的：
 *
 *   /?agui=trace&trace=/traces/tool.jsonl   切到某份轨迹，不用重启 dev server
 *   /?agui=sse&url=/agui/agent
 *   /?agui=off                              强制回到 mock，方便对比
 *
 * 为什么给 URL 这么高的优先级：切数据源本来就是「我想现在看这个」，
 * 为它停下 dev server 改 env 再重启，成本远高于直接改地址栏；
 * 而且带参数的链接可以直接贴给别人、可以写进 e2e，env 做不到这两点。
 */
export function resolveAguiRuntime(): AguiRuntime {
  const params =
    typeof window === "undefined"
      ? null
      : new URLSearchParams(window.location.search)
  const mode = (params?.get("agui") ?? "").toLowerCase()

  if (mode === "off") return { source: null, url: "", trace: "", speed: 1 }

  function approvedQueryPath(name: string, prefix: string) {
    const value = params?.get(name)?.trim()
    if (!value || !value.startsWith(prefix) || typeof window === "undefined") return ""
    try {
      const parsed = new URL(value, window.location.origin)
      return parsed.origin === window.location.origin && parsed.pathname.startsWith(prefix)
        ? parsed.pathname + parsed.search
        : ""
    } catch {
      return ""
    }
  }
  const trace = approvedQueryPath("trace", "/traces/") || aguiConfig.trace
  const url = approvedQueryPath("url", "/agui/") || aguiConfig.url
  const speed = Number(params?.get("speed") ?? 0) || aguiConfig.speed

  // trace 优先：它不依赖外部进程，通常意味着「我在演示/调试」
  if (trace) return { source: "trace", url: "", trace, speed }
  if (url) return { source: "http", url, trace: "", speed }
  return { source: null, url: "", trace: "", speed }
}
