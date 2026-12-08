/**
 * 把内置场景导出成可回放的轨迹文件。
 *
 *   npm run agui:traces                 全部场景 → public/traces/*.jsonl
 *   npm run agui:traces -- plan tool    只导这几个
 *
 * 导出的是「一次 run 的完整事件记录」，前端用
 *   VITE_AGUI_TRACE=/traces/plan.jsonl
 * 就能在不起后端的情况下，走真 SSE 解析把它放出来。
 *
 * 有了真模型之后，这个脚本换成「从真后端录」，文件格式不用变。
 */
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { scenarioIds, scenarioToEvents } from "@/lib/agui/fixtures"
import { toJsonl, validateTrace } from "@/lib/agui/trace"
import type { ScenarioId } from "@/lib/ai-scenarios"

const here = dirname(fileURLToPath(import.meta.url))
const outDir = resolve(here, "..", "public", "traces")

const wanted = process.argv.slice(2)
const all = scenarioIds()
const targets = wanted.length
  ? all.filter((id) => wanted.includes(id))
  : all

if (targets.length === 0) {
  console.error(`没有匹配的场景。可用：${all.join(", ")}`)
  process.exit(1)
}

await mkdir(outDir, { recursive: true })

let totalEvents = 0
let totalBytes = 0
let problemCount = 0

for (const id of targets as ScenarioId[]) {
  const events = scenarioToEvents(id)
  const problems = validateTrace(events)
  const jsonl = toJsonl(events)
  const path = join(outDir, `${id}.jsonl`)

  await writeFile(path, jsonl, "utf8")

  const bytes = Buffer.byteLength(jsonl)
  totalEvents += events.length
  totalBytes += bytes
  problemCount += problems.length

  const size = `${(bytes / 1024).toFixed(1)} KB`.padStart(7)
  console.log(`  ${id.padEnd(18)} ${String(events.length).padStart(3)} 事件 ${size}`)

  for (const problem of problems) console.warn(`    ! ${problem}`)
}

console.log(
  `\n${targets.length} 份轨迹 → public/traces/` +
    `（${totalEvents} 个事件，${(totalBytes / 1024).toFixed(1)} KB）`
)
console.log(`回放：VITE_AGUI_TRACE=/traces/${targets[0]}.jsonl npm run dev`)

if (problemCount > 0) {
  console.error(`\n有 ${problemCount} 处结构问题，回放可能留下永远 running 的卡片`)
  process.exitCode = 1
}
