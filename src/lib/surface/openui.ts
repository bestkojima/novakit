import type { Catalog } from "./registry"
import { describeCatalog, lookup } from "./registry"
import { resolveSurface } from "./schema"
import type { JsonValue, Surface, SurfaceNode } from "./types"

/**
 * OpenUI Lang 适配器（子集实现，不引 @openuidev/*）。
 *
 * 只支持这套语法：
 *   root = Column([title, task])
 *   title = Text("把两步排回去", "muted")
 *   task = MathStep("解方程 2x − 1 = 5", {...})
 *
 * 支持的表达式：组件调用、字符串、数字、布尔、null、引用、数组、对象。
 * 刻意不支持表达式运算、循环、条件——这些属于 agent 的推理，不该塞进界面描述。
 *
 * Lang 里没有 dataModel 的概念，所以序列化前先把绑定解析成字面值；
 * 反方向（Lang → Surface）自然也不产生 dataModel。
 */

type Formula =
  | { kind: "call"; name: string; args: Formula[] }
  | { kind: "list"; items: Formula[] }
  | { kind: "object"; entries: Array<[string, Formula]> }
  | { kind: "literal"; value: JsonValue }
  | { kind: "ref"; name: string }

type Statement = { name: string; value: Formula }

type Token = { kind: "ident" | "string" | "number" | "punct" | "nl"; value: string }

const PUNCTUATION = new Set(["(", ")", "[", "]", "{", "}", ",", ":", "=", ";"])

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let index = 0

  while (index < source.length) {
    const char = source[index]!

    if (char === "\n") {
      tokens.push({ kind: "nl", value: "\n" })
      index += 1
      continue
    }
    if (char === " " || char === "\t" || char === "\r") {
      index += 1
      continue
    }
    if (char === "#" || (char === "/" && source[index + 1] === "/")) {
      while (index < source.length && source[index] !== "\n") index += 1
      continue
    }
    if (PUNCTUATION.has(char)) {
      tokens.push({ kind: "punct", value: char })
      index += 1
      continue
    }
    if (char === '"' || char === "'") {
      const quote = char
      let value = ""
      index += 1
      while (index < source.length && source[index] !== quote) {
        if (source[index] === "\\") {
          index += 1
          value += source[index] ?? ""
        } else {
          value += source[index]
        }
        index += 1
      }
      index += 1
      tokens.push({ kind: "string", value })
      continue
    }
    if (/[0-9]/.test(char) || (char === "-" && /[0-9]/.test(source[index + 1] ?? ""))) {
      let end = index + 1
      while (end < source.length && /[0-9.]/.test(source[end]!)) end += 1
      tokens.push({ kind: "number", value: source.slice(index, end) })
      index = end
      continue
    }
    if (/[A-Za-z_$]/.test(char)) {
      let end = index
      while (end < source.length && /[A-Za-z0-9_$]/.test(source[end]!)) end += 1
      tokens.push({ kind: "ident", value: source.slice(index, end) })
      index = end
      continue
    }
    index += 1
  }

  return tokens
}

function parseProgram(source: string): { statements: Statement[]; issues: string[] } {
  const tokens = tokenize(source)
  const issues: string[] = []
  const statements: Statement[] = []
  let cursor = 0

  const at = (offset = 0): Token | undefined => tokens[cursor + offset]
  const skipNewlines = () => {
    while (at()?.kind === "nl") cursor += 1
  }
  const skipSeparators = () => {
    while (at()?.kind === "nl" || at()?.value === ";") cursor += 1
  }

  function parseFormula(): Formula {
    skipNewlines()
    const token = at()
    if (!token) {
      issues.push("表达式意外结束")
      return { kind: "literal", value: null }
    }

    if (token.kind === "string") {
      cursor += 1
      return { kind: "literal", value: token.value }
    }
    if (token.kind === "number") {
      cursor += 1
      return { kind: "literal", value: Number(token.value) }
    }

    if (token.value === "[") {
      cursor += 1
      const items: Formula[] = []
      while (true) {
        skipNewlines()
        const next = at()
        if (!next) break
        if (next.value === "]") {
          cursor += 1
          break
        }
        items.push(parseFormula())
        skipNewlines()
        if (at()?.value === ",") cursor += 1
      }
      return { kind: "list", items }
    }

    if (token.value === "{") {
      cursor += 1
      const entries: Array<[string, Formula]> = []
      while (true) {
        skipNewlines()
        const keyToken = at()
        if (!keyToken) break
        if (keyToken.value === "}") {
          cursor += 1
          break
        }
        cursor += 1
        skipNewlines()
        if (at()?.value === ":") cursor += 1
        entries.push([keyToken.value, parseFormula()])
        skipNewlines()
        if (at()?.value === ",") cursor += 1
      }
      return { kind: "object", entries }
    }

    if (token.kind === "ident") {
      cursor += 1
      if (token.value === "true") return { kind: "literal", value: true }
      if (token.value === "false") return { kind: "literal", value: false }
      if (token.value === "null") return { kind: "literal", value: null }

      if (at()?.value === "(") {
        cursor += 1
        const args: Formula[] = []
        while (true) {
          skipNewlines()
          const next = at()
          if (!next) break
          if (next.value === ")") {
            cursor += 1
            break
          }
          args.push(parseFormula())
          skipNewlines()
          if (at()?.value === ",") cursor += 1
        }
        return { kind: "call", name: token.value, args }
      }

      return { kind: "ref", name: token.value }
    }

    issues.push(`无法解析的片段：${token.value}`)
    cursor += 1
    return { kind: "literal", value: null }
  }

  while (true) {
    skipSeparators()
    const token = at()
    if (!token) break

    if (token.kind !== "ident") {
      issues.push(`语句应以名字开头，收到 ${token.value}`)
      cursor += 1
      continue
    }

    const name = token.value
    cursor += 1
    skipNewlines()

    if (at()?.value !== "=") {
      issues.push(`${name} 后面缺少 =`)
      continue
    }

    cursor += 1
    statements.push({ name, value: parseFormula() })
  }

  return { statements, issues }
}

function statementId(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_$]/g, "_")
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned
}

export type OpenUiParseResult = { surface: Surface; issues: string[] }

export function surfaceFromOpenUi(
  program: string,
  catalog: Catalog,
  options: { surfaceId?: string } = {}
): OpenUiParseResult {
  const source = program.replace(/```[a-zA-Z]*\n?/g, "").trim()
  const { statements, issues } = parseProgram(source)
  const declared = new Map(statements.map((statement) => [statement.name, statement.value]))
  const nodes = new Map<string, SurfaceNode>()
  const built = new Map<string, string | null>()
  const order: string[] = []

  function buildNamed(name: string): string | null {
    if (built.has(name)) return built.get(name) ?? null
    const formula = declared.get(name)
    if (!formula) {
      issues.push(`引用了未定义的语句：${name}`)
      built.set(name, null)
      return null
    }
    const id = statementId(name)
    return buildNode(id, formula)
  }

  function buildNode(id: string, formula: Formula): string | null {
    if (formula.kind === "list") {
      issues.push(`${id} 是裸数组，只有 root 可以这么写`)
      return null
    }
    if (formula.kind !== "call") {
      issues.push(`${id} 不是组件调用，已跳过`)
      return null
    }

    const spec = lookup(catalog, formula.name)
    if (!spec) issues.push(`未注册的组件：${formula.name}`)

    const propNames = spec?.positional ?? (spec ? Object.keys(spec.props) : [])
    const props: Record<string, JsonValue> = {}
    const children: string[] = []

    const toValue = (value: Formula): JsonValue => {
      switch (value.kind) {
        case "literal":
          return value.value
        case "ref":
          return value.name
        case "list":
          return value.items.map(toValue)
        case "object":
          return Object.fromEntries(value.entries.map(([key, item]) => [key, toValue(item)]))
        case "call":
          issues.push(`参数位置不支持嵌套组件：${value.name}`)
          return value.name
      }
    }

    const pushChild = (value: Formula, syntheticId: string) => {
      if (value.kind === "ref") {
        const childId = buildNamed(value.name)
        if (childId) children.push(childId)
        return
      }
      if (value.kind === "call") {
        const childId = buildNode(`${id}__${syntheticId}`, value)
        if (childId) children.push(childId)
        return
      }
      issues.push(`${id} 的子组件必须是引用或组件调用`)
    }

    formula.args.forEach((arg, index) => {
      const key = propNames[index] ?? `arg${index + 1}`
      const schema = spec?.props[key]

      if (schema?.type === "children" || key === "children") {
        if (arg.kind === "list") {
          arg.items.forEach((item, childIndex) => pushChild(item, String(childIndex)))
        } else {
          pushChild(arg, "0")
        }
        return
      }

      // null 表示「这个位置空着」，不是真的 null 值：不写进 props，交给默认值
      if (arg.kind === "literal" && arg.value === null) return

      props[key] = toValue(arg)
    })

    nodes.set(id, {
      id,
      type: formula.name,
      props,
      ...(children.length ? { children } : {}),
    })
    order.push(id)
    built.set(id, id)
    return id
  }

  const rootStatement = statements.find((statement) => statement.name === "root") ?? statements[0]
  let root = ""

  if (rootStatement) {
    if (rootStatement.value.kind === "list") {
      // root = [a, b] 的简写：隐式套一层 Column
      const children: string[] = []
      rootStatement.value.items.forEach((item) => {
        if (item.kind !== "ref") {
          issues.push("root 数组里只能是引用")
          return
        }
        const childId = buildNamed(item.name)
        if (childId) children.push(childId)
      })
      nodes.set("root", { id: "root", type: "Column", props: {}, children })
      order.push("root")
      root = "root"
    } else {
      root = buildNamed(rootStatement.name) ?? ""
    }
  }

  for (const statement of statements) {
    if (!built.has(statement.name)) buildNamed(statement.name)
  }

  const list = [root, ...order.filter((id) => id !== root)]
    .map((id) => nodes.get(id))
    .filter((node): node is SurfaceNode => Boolean(node))

  if (!root || list.length === 0) {
    issues.push("没有解析出可渲染的组件")
  }

  return {
    surface: {
      surfaceId: options.surfaceId ?? "openui",
      catalogId: catalog.id,
      root,
      nodes: list,
      dataModel: {},
    },
    issues,
  }
}

function formatValue(value: JsonValue): string {
  if (typeof value === "string") return JSON.stringify(value)
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (value === null) return "null"
  if (Array.isArray(value)) return `[${value.map(formatValue).join(", ")}]`
  const entries = Object.entries(value)
  if (entries.length === 0) return "{}"
  return `{ ${entries.map(([key, item]) => `${key}: ${formatValue(item)}`).join(", ")} }`
}

export function toOpenUiLang(surface: Surface, catalog: Catalog): string {
  const resolved = resolveSurface(surface)
  const byId = new Map(resolved.nodes.map((node) => [node.id, node]))
  const nameOf = (id: string) => (id === resolved.root ? "root" : statementId(id))

  const ordered = [
    resolved.root,
    ...resolved.nodes
      .map((node) => node.id)
      .filter((id) => id !== resolved.root)
      .sort(),
  ]

  const lines: string[] = []

  for (const id of ordered) {
    const node = byId.get(id)
    if (!node) continue

    const spec = lookup(catalog, node.type)
    const propNames = spec?.positional ?? Object.keys(node.props)
    const args: string[] = []

    const childProps = new Set(
      Object.entries(spec?.props ?? {})
        .filter(([, schema]) => schema.type === "children")
        .map(([key]) => key)
    )
    if (node.children?.length && childProps.size === 0) childProps.add("children")

    for (const key of propNames) {
      if (childProps.has(key)) {
        args.push(`[${(node.children ?? []).map(nameOf).join(", ")}]`)
        continue
      }
      const value = node.props[key]
      // 位置参数不能跳过：缺一个后面的就会错位，空位写 null 让解析端忽略
      if (value === undefined) {
        args.push("null")
        continue
      }
      args.push(formatValue(value))
    }

    // 没在 positional 里声明、但实际存在的 prop 追加在后面，避免静默丢字段
    for (const [key, value] of Object.entries(node.props)) {
      if (propNames.includes(key)) continue
      args.push(formatValue(value))
    }

    lines.push(`${nameOf(node.id)} = ${node.type}(${args.join(", ")})`)
  }

  return lines.join("\n")
}

/** 给模型看的 Lang 速查：组件签名 + 硬规则 */
export function openUiSystemPrompt(catalog: Catalog): string {
  return [
    "用 OpenUI Lang 描述界面：每条语句一个组件节点，`root` 是根，子组件用 [id, id] 引用。",
    "",
    describeCatalog(catalog),
    "",
    "规则：字符串用双引号；对象写成 { key: value }；不要输出 Markdown 或解释。",
  ].join("\n")
}
