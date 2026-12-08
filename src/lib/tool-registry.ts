/**
 * 给模型声明的工具 + 本地假执行器。
 *
 * 两个工具：
 * - run_command：假装执行 shell 命令，返回预设输出（不会真的跑命令）
 * - calculator：真的算数，自己写了个递归下降解析，不碰 eval
 *
 * 接真后端时，只需要把 runTool 换成真正的执行实现，声明部分不用动。
 */

export type ToolSpec = {
  type: "function"
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export type ToolCall = {
  id: string
  name: string
  /** 模型给的原始 JSON 字符串，可能不完整，执行前要 parse */
  args: string
}

export const TOOLS: ToolSpec[] = [
  {
    type: "function",
    function: {
      name: "run_command",
      description:
        "在项目目录里执行一条 shell 命令（演示环境不会真正执行，只返回模拟输出）",
      parameters: {
        type: "object",
        properties: {
          command: {
            type: "string",
            description: "要执行的命令，例如 pnpm exec tsc --noEmit",
          },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "calculator",
      description: "计算一个四则运算表达式，支持 + - * / 和括号",
      parameters: {
        type: "object",
        properties: {
          expression: {
            type: "string",
            description: "算式，例如 (12 + 8) * 3 / 4",
          },
        },
        required: ["expression"],
      },
    },
  },
]

export const TOOL_NAMES = TOOLS.map((tool) => tool.function.name)

type ToolArgs = Record<string, unknown>

/** 执行工具，返回给模型看的文本结果 */
export async function runTool(
  name: string,
  rawArgs: string
): Promise<{ output: string; language?: string; state: "done" | "error" }> {
  const args = parseArgs(rawArgs)

  if (name === "calculator") {
    const expression = readString(args, "expression")
    if (!expression) {
      return { output: "缺少 expression 参数", state: "error" }
    }

    try {
      const value = evaluateExpression(expression)
      return {
        output: `${expression} = ${formatNumber(value)}`,
        language: "bash",
        state: "done",
      }
    } catch (error) {
      return {
        output: `计算失败：${(error as Error).message}`,
        state: "error",
      }
    }
  }

  if (name === "run_command") {
    const command = readString(args, "command")
    if (!command) return { output: "缺少 command 参数", state: "error" }
    return { output: fakeCommandOutput(command), language: "bash", state: "done" }
  }

  return { output: `未知工具：${name}`, state: "error" }
}

function parseArgs(raw: string): ToolArgs {
  try {
    const value: unknown = JSON.parse(raw || "{}")
    return value && typeof value === "object" ? (value as ToolArgs) : {}
  } catch {
    return {}
  }
}

function readString(args: ToolArgs, key: string) {
  const value = args[key]
  return typeof value === "string" ? value : ""
}

/* -------------------------------------------------------------------------- */
/* run_command：预设输出                                                       */
/* -------------------------------------------------------------------------- */

function fakeCommandOutput(command: string) {
  const rules: [RegExp, string][] = [
    [/tsc|type-?check|类型检查/i, "✓ 0 errors\n✓ 2283 modules checked"],
    [/vitest|test|测试/i, "✓ chat/streams tokens (12ms)\n✓ composer/enter sends (8ms)\n\n2 passed"],
    [/build|构建/i, "vite v8.4.0 building client environment...\n✓ 2283 modules transformed.\n✓ built in 1.28s"],
    [/^ls|^dir|文件/i, "src/\npublic/\npackage.json\nvite.config.ts"],
    [/pwd/, "/workspace/react_shadcn"],
  ]

  const hit = rules.find(([pattern]) => pattern.test(command))
  const body = hit ? hit[1] : `(demo) 未真正执行：${command}`
  return `$ ${command}\n${body}`
}

/* -------------------------------------------------------------------------- */
/* calculator：递归下降解析                                                    */
/* -------------------------------------------------------------------------- */

export function evaluateExpression(input: string): number {
  const tokens = tokenize(input)
  let cursor = 0

  function peek() {
    return tokens[cursor]
  }

  function next() {
    return tokens[cursor++]
  }

  function parseExpression(): number {
    let value = parseTerm()
    while (peek() === "+" || peek() === "-") {
      const op = next()
      const right = parseTerm()
      value = op === "+" ? value + right : value - right
    }
    return value
  }

  function parseTerm(): number {
    let value = parseFactor()
    while (peek() === "*" || peek() === "/") {
      const op = next()
      const right = parseFactor()
      if (op === "/" && right === 0) throw new Error("除数为 0")
      value = op === "*" ? value * right : value / right
    }
    return value
  }

  function parseFactor(): number {
    const token = next()
    if (token === undefined) throw new Error("表达式不完整")
    if (token === "(") {
      const value = parseExpression()
      if (next() !== ")") throw new Error("括号不匹配")
      return value
    }
    if (token === "-") return -parseFactor()
    if (token === "+") return parseFactor()

    const value = Number(token)
    if (Number.isNaN(value)) throw new Error(`无法识别的字符：${token}`)
    return value
  }

  const result = parseExpression()
  if (cursor < tokens.length) throw new Error("表达式末尾有多余内容")
  if (!Number.isFinite(result)) throw new Error("结果不是有限数")
  return result
}

function tokenize(input: string) {
  const tokens: string[] = []
  const pattern = /\s*(\d+(?:\.\d+)?|[()+\-*/])\s*/g
  let match: RegExpExecArray | null

  while ((match = pattern.exec(input)) !== null) {
    tokens.push(match[1])
    if (pattern.lastIndex === 0) break
  }

  const compact = input.replace(/\s/g, "")
  if (tokens.join("") !== compact) throw new Error("表达式里有无法识别的字符")
  return tokens
}

function formatNumber(value: number) {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)))
}
