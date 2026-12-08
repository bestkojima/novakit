#!/usr/bin/env node
/**
 * 为 skill 里的大文档快照生成标题索引。
 *
 * 有些 skill 的上游 SKILL.md 要求「按标题检索」某份整站文档（比如 ui-sdk 的
 * docs/core.md，400 KB 以上）。这类文件必须留在 references/ 里备用，
 * 但整份读进上下文没有意义，所以这里抽出一份「标题 → 行号」的索引：
 * 先在索引里定位，再用 read_file 的 offset/limit 读那一段。
 *
 * 用法：npm run skill:docs
 */
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const MARKER = "<!-- generated-by: scripts/skill-docs.mjs -->"

/** 需要索引的文档快照。新增一份就加一条。 */
const DOCS = [
  {
    file: "skill/ui-sdk/references/core.md",
    label: "`core.md`",
    source: "https://ui-sdk.dev/docs/core.md",
  },
  {
    file: "skill/ui-sdk/references/agents.md",
    label: "`agents.md`",
    source: "https://ui-sdk.dev/docs/agents.md",
  },
]

const OUTPUT = "skill/ui-sdk/references/docs-index.md"

const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const HEADING = /^(#{1,2})\s+(\S.*)$/

/** 跳过 frontmatter、代码块里的 # 注释，只收真正的 h1/h2 */
function collectHeadings(lines) {
  const headings = []
  let fence = null
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const f = line.match(FENCE)
    if (f) {
      const marker = f[1][0]
      if (fence === null) fence = marker
      else if (fence === marker) fence = null
      continue
    }
    if (fence !== null) continue

    const h = line.match(HEADING)
    if (h) headings.push({ level: h[1].length, line: i + 1, text: h[2].trim() })
  }
  return headings
}

function kb(bytes) {
  return `${Math.round(bytes / 1024)} KB`
}

function cell(text) {
  return text.replace(/\|/g, "\\|")
}

function build() {
  const rows = []
  const sections = []

  for (const doc of DOCS) {
    const full = path.join(ROOT, doc.file)
    if (!fs.existsSync(full)) {
      console.warn(`[skill:docs] 跳过 ${doc.file}：文件不存在`)
      continue
    }
    const text = fs.readFileSync(full, "utf8").replace(/\r\n/g, "\n")
    const lines = text.split("\n")
    const headings = collectHeadings(lines)

    rows.push(
      `| ${doc.label} | ${lines.length} | ${kb(fs.statSync(full).size)} | ${headings.length} |`
    )

    const body = [
      `## ${doc.label}`,
      "",
      `来源 \`${doc.source}\`。`,
      "",
      "| 行 | 标题 |",
      "| --- | --- |",
    ]
    for (const h of headings) {
      body.push(`| ${h.line} | ${cell(`${"#".repeat(h.level)} ${h.text}`)} |`)
    }
    body.push("")
    sections.push(body.join("\n"))
  }

  if (rows.length === 0) {
    console.error("[skill:docs] 没有可索引的文档，先跑一遍快照下载")
    process.exit(1)
  }

  const lines = [
    MARKER,
    "",
    "# 大文档标题索引",
    "",
    "`references/` 里的整站文档快照（几百 KB）不要整份读取，也不会自动进上下文：",
    "先在本文件里按标题查到行号，再用 `read_file` 的 `offset` / `limit` 读那一段；",
    "或者直接在原文里 grep 标题，例如 `^#{1,3} popup`。",
    "",
    "下表只列 h1 / h2；更细的 h3 在正文里 grep `^### `。",
    "",
    "| 文档 | 行数 | 体积 | 标题数 |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
    ...sections,
  ]

  const target = path.join(ROOT, OUTPUT)
  const content = lines.join("\n").replace(/\n{3,}/g, "\n\n")
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, content, "utf8")
  console.log(`[skill:docs] ${OUTPUT}：索引 ${rows.length} 份文档`)
}

build()
