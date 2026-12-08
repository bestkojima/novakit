import { AguiProvider } from "@/lib/agui/provider"
import { mockModelProvider, type ModelProvider } from "@/lib/mock-model-provider"
import { OpenAICompatibleProvider } from "@/lib/openai-provider"
import {
  isProviderConfigured,
  resolveAguiRuntime,
  toolsEnabled,
} from "@/lib/provider-config"

/**
 * 唯一的 provider 出口。
 *
 * 四档，按「离真实有多远」排：
 *   trace  → 轨迹回放（静态 JSONL，走真 SSE 解析，不用起后端）
 *   http   → AG-UI 后端（POST + SSE，事件流驱动界面）
 *   llm    → OpenAI 兼容后端（chat completions 流）
 *   都没配 → 内置 mock
 *
 * 前两档由 `resolveAguiRuntime()` 决定，`.env` 和地址栏都能配（见 provider-config）。
 * 四条路的输出类型完全相同（`StreamEvent`），所以组件一行都不用改。
 */
const aguiRuntime = resolveAguiRuntime()

export const aguiSource = aguiRuntime.source
export const usingAguiProvider = aguiSource !== null
export const usingMockProvider = !usingAguiProvider && !isProviderConfigured()

export const modelProvider: ModelProvider = usingAguiProvider
  ? new AguiProvider({
      url: aguiRuntime.url || undefined,
      trace: aguiRuntime.trace || undefined,
      speed: aguiRuntime.speed,
    })
  : usingMockProvider
    ? mockModelProvider
    : new OpenAICompatibleProvider(undefined, toolsEnabled)

/** 给界面用的说明文字，避免用户不知道自己在跟谁说话 */
export const providerLabel =
  aguiSource === "trace"
    ? "AG-UI · 轨迹"
    : aguiSource === "http"
      ? "AG-UI · SSE"
      : usingMockProvider
        ? "Mock"
        : "OpenAI 兼容"
