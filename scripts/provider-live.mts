/**
 * 用 .env.local 里的真实配置跑一次，确认 endpoint / key / model 都对得上。
 *
 *   npm run provider:live
 *   npm run provider:live -- "自定义提示词"
 *
 * 与 provider:smoke 的区别：smoke 用本地假服务验证解析逻辑，live 打真后端。
 */
import { readFileSync } from "node:fs"

import type { StreamEvent } from "@/lib/mock-model-provider"
import { OpenAICompatibleProvider } from "@/lib/openai-provider"
import type { ChatModelId } from "@/lib/models"

/** 读 .env.local 填进 process.env；没有这个文件就只用已有的环境变量 */
function loadEnvFile() {
  try {
    const url = new URL("../.env.local", import.meta.url)
    const raw = readFileSync(url, "utf8")

    for (const line of raw.split("\n")) {
      const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/)
      if (!match) continue
      const [, key, value] = match
      if (!key.startsWith("VITE_LLM_")) continue
      process.env[key] ??= value.replace(/^["']|["']$/g, "")
    }
  } catch {
    // 没有 .env.local 就跳过，靠外部环境变量
  }
}

async function main() {
  loadEnvFile()

  const rawBase = process.env.VITE_LLM_BASE_URL ?? ""

  // 以 / 开头的是给浏览器用的 dev 代理路径，脚本里补成绝对地址，
  // 这样 provider:live 也能顺带验证 Vite 代理是否通畅。
  const config = {
    baseUrl: rawBase.startsWith("/") ? `http://localhost:5173${rawBase}` : rawBase,
    apiKey: process.env.VITE_LLM_API_KEY ?? "",
    model: process.env.VITE_LLM_MODEL ?? "",
  }

  if (!config.baseUrl || !config.apiKey) {
    console.log("没有配置：请在 .env.local 里填 VITE_LLM_BASE_URL 与 VITE_LLM_API_KEY")
    process.exitCode = 1
    return
  }

  const prompt = process.argv[2] ?? "用两句话说明什么是流式输出。"
  const provider = new OpenAICompatibleProvider(config)

  console.log(`\n端点  ${config.baseUrl}`)
  console.log(`模型  ${config.model || "（用界面上选的 id）"}`)
  console.log(`提示  ${prompt}\n`)

  const started = Date.now()
  const events: StreamEvent[] = []
  let firstChunkAt = 0

  try {
    for await (const event of provider.streamChat({
      messages: [{ role: "user", content: prompt }],
      model: "nova-2.0" as ChatModelId,
      reasoningEffort: "medium",
    })) {
      if (!firstChunkAt) firstChunkAt = Date.now() - started
      events.push(event)
    }
  } catch (error) {
    console.log(`失败：${(error as Error).message}`)
    process.exitCode = 1
    return
  }

  const text = events
    .filter((event) => event.type === "text-delta")
    .map((event) => (event.type === "text-delta" ? event.delta : ""))
    .join("")

  const reasoning = events
    .map((event) => (event.type === "part" ? event.part : null))
    .find((part) => part?.type === "reasoning")

  const parts = events.filter((event) => event.type === "part")
  const tools = parts
    .map((event) => (event.type === "part" ? event.part : null))
    .filter((part) => part?.type === "tool")

  console.log(`首包    ${firstChunkAt}ms`)
  console.log(`总耗时  ${Date.now() - started}ms`)
  console.log(`正文    ${text.length} 字`)
  console.log(`part    ${parts.length} 个`)
  for (const tool of tools) {
    if (tool?.type !== "tool") continue
    console.log(
      `工具    ${tool.name}  ${tool.state}  ${tool.input.replace(/\n/g, " ").slice(0, 60)}`
    )
  }
  console.log(
    `思考    ${
      reasoning?.type === "reasoning"
        ? `${reasoning.text.length} 字 · ${reasoning.durationMs}ms`
        : "后端没有返回 reasoning_content"
    }\n`
  )
  console.log("—— 回复 ——")
  console.log(text.slice(0, 300) || "（空）")
  console.log()
}

await main()
