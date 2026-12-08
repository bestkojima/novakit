#!/usr/bin/env node
/**
 * 从仓库根目录 skill/ 生成 .codebuddy/skills/ 下的索引 stub。
 *
 * skill/            真实内容（唯一源）
 * .codebuddy/skills/  只有 stub，供 CodeBuddy 扫描发现
 *
 * 用法：npm run skill:index
 */
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const SOURCE_DIR = path.join(ROOT, "skill")
const INDEX_DIR = path.join(ROOT, ".codebuddy", "skills")
const MARKER = "<!-- generated-by: scripts/skill-index.mjs -->"

function fail(message) {
  console.error(`[skill:index] ${message}`)
  process.exit(1)
}

function readMeta(file) {
  // 上游 SKILL.md 可能带 BOM、用 YAML 折叠块（description: >-）或引号
  const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!match) return null

  const lines = match[1].split(/\r?\n/)
  const meta = {}
  for (let i = 0; i < lines.length; i += 1) {
    const kv = lines[i].match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!kv) continue

    let value = kv[2].trim()
    if (/^[>|][+-]?$/.test(value)) {
      // 折叠/字面块：收成单行，stub 的 frontmatter 必须是单行
      const parts = []
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) {
        parts.push(lines[(i += 1)].trim())
      }
      value = parts.join(" ")
    } else if (/^(["']).*\1$/.test(value)) {
      value = value.slice(1, -1)
    }
    meta[kv[1]] = value
  }
  return meta
}

/**
 * 递归收集 skill 目录下除 SKILL.md 之外的文件（相对路径，正斜杠）。
 * 超过 64 KB 的标出体积：整站文档快照必须按标题检索，不能整份读。
 */
const BIG_FILE_BYTES = 64 * 1024

function listResources(dir, base = dir) {
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
  const files = []
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...listResources(full, base))
      continue
    }
    const rel = path.relative(base, full).split(path.sep).join("/")
    if (rel === "SKILL.md") continue
    const size = fs.statSync(full).size
    const note =
      size >= BIG_FILE_BYTES
        ? `（${Math.round(size / 1024)} KB，大文件：先按标题定位再分段读，不要整份读取）`
        : ""
    files.push({ rel, note })
  }
  return files
}

function renderStub({ name, description, resources }) {
  const lines = [
    MARKER,
    "---",
    `name: ${name}`,
    `description: ${description}`,
    "---",
    "",
    `# ${name} · 索引`,
    "",
    `真实内容位于仓库根目录 \`skill/${name}/\`。本文件由 \`npm run skill:index\` 生成，`,
    "只负责让 CodeBuddy 发现该 skill，请勿手改。",
    "",
    "## 使用步骤",
    "",
    `1. 读取 \`skill/${name}/SKILL.md\`，按其中流程执行。`,
  ]

  if (resources.length > 0) {
    lines.push(
      "2. 仅当需要更深细节时，再按需读取下列文件。",
      "",
      "## 附带文件",
      ""
    )
    for (const file of resources) {
      lines.push(`- \`skill/${name}/${file.rel}\`${file.note}`)
    }
  } else {
    lines.push("2. 该 skill 没有附带文件，全部内容都在 SKILL.md 内。")
  }

  lines.push("")
  return lines.join("\n")
}

function main() {
  if (!fs.existsSync(SOURCE_DIR)) {
    fail(`找不到源目录 ${path.relative(ROOT, SOURCE_DIR)}/`)
  }

  const entries = fs
    .readdirSync(SOURCE_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name))

  const skills = []
  for (const entry of entries) {
    const skillDir = path.join(SOURCE_DIR, entry.name)
    const skillFile = path.join(skillDir, "SKILL.md")
    if (!fs.existsSync(skillFile)) {
      fail(`skill/${entry.name}/ 缺少 SKILL.md`)
    }

    const meta = readMeta(skillFile)
    if (!meta) fail(`skill/${entry.name}/SKILL.md 缺少 frontmatter`)
    if (meta.name !== entry.name) {
      fail(`skill/${entry.name}/SKILL.md 的 name 必须是 "${entry.name}"，实际 "${meta.name ?? ""}"`)
    }
    if (!meta.description) {
      fail(`skill/${entry.name}/SKILL.md 缺少 description`)
    }

    skills.push({
      name: entry.name,
      description: meta.description,
      resources: listResources(skillDir),
    })
  }

  fs.mkdirSync(INDEX_DIR, { recursive: true })

  let written = 0
  let unchanged = 0
  for (const skill of skills) {
    const targetDir = path.join(INDEX_DIR, skill.name)
    const targetFile = path.join(targetDir, "SKILL.md")
    const content = renderStub(skill)

    if (fs.existsSync(targetFile) && fs.readFileSync(targetFile, "utf8") === content) {
      unchanged += 1
      continue
    }
    fs.mkdirSync(targetDir, { recursive: true })
    fs.writeFileSync(targetFile, content, "utf8")
    written += 1
    console.log(`  updated  .codebuddy/skills/${skill.name}/SKILL.md`)
  }

  // 清理源目录已删除、且由本脚本生成的旧 stub
  const known = new Set(skills.map((skill) => skill.name))
  for (const entry of fs.readdirSync(INDEX_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory() || known.has(entry.name)) continue
    const stub = path.join(INDEX_DIR, entry.name, "SKILL.md")
    if (!fs.existsSync(stub)) continue
    if (!fs.readFileSync(stub, "utf8").startsWith(MARKER)) continue
    fs.rmSync(path.join(INDEX_DIR, entry.name), { recursive: true, force: true })
    console.log(`  removed  .codebuddy/skills/${entry.name}/`)
  }

  console.log(
    `[skill:index] ${skills.length} 个 skill：写入 ${written}，未变 ${unchanged}`
  )
}

main()
