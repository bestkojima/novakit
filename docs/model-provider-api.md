# Model Provider 接入文档

本文档面向后续接手本项目的编码 Agent，说明当前 Mock 对话如何根据提示词分类、21 个 AI Elements 组件如何被动态触发，以及如何把 `MockModelProvider` 替换成真实后端。

## 1. 当前架构

```text
用户输入提示词
  ↓
App.tsx handleSend()
  ↓
MockModelProvider.streamChat()
  ├─ classifyPrompt()：识别提示词意图
  ├─ 先 yield part 事件：Reasoning / Tool / Plan / Context ...
  └─ 再 yield text-delta：最终文本结论
  ↓
App.tsx 追加 message.parts 和 message.content
  ↓
MessageBubble → AiPartView → 对应 AI Element
```

左侧 21 个场景不是静态结果页，而是“提示词预设”：

- 点击场景 → 只把示例提示词填入输入框
- 用户发送 → Provider 分类 → 对应组件才出现

关键文件：

| 文件 | 职责 |
|---|---|
| `src/lib/ai-types.ts` | `AiPart` 结构化消息类型 |
| `src/lib/ai-scenarios.ts` | 21 个提示词预设、组件模板和场景回复 |
| `src/lib/models.ts` | 模型 id、名称、流式节奏 |
| `src/lib/mock-model-provider.ts` | `ModelProvider` 接口与本地 Mock 实现 |
| `src/components/ai/ai-elements.tsx` | 21 个 AI Elements 展示组件 |
| `src/components/ai/ai-part-view.tsx` | `AiPart` → 组件的映射 |
| `src/components/chat/message-bubble.tsx` | 普通文本消息和 parts 消息的统一渲染 |
| `src/App.tsx` | 会话状态、发送、停止、提示词预设切换 |

## 2. Provider 接口

真实后端必须满足下面的客户端接口：

### 2.1 客户端接口

```ts
export type ProviderMessage = {
  role: "user" | "assistant"
  content: string
}

export type StreamChatOptions = {
  messages: ProviderMessage[]
  model: "nova-2.0" | "nova-2.0-mini" | "nova-reasoning"
  signal?: AbortSignal
}

export type StreamEvent =
  | { type: "text-delta"; delta: string }
  | { type: "part"; part: AiPart }

export interface ModelProvider {
  readonly id: string
  streamChat(options: StreamChatOptions): AsyncIterable<StreamEvent>
}
```

当前 Mock 的发送顺序：

1. 等待约 `420ms`，让输入中动画出现。
2. 根据提示词分类，逐个 `yield { type: "part" }`，间隔约 `320ms`。
3. 再按 1–5 个字符 `yield { type: "text-delta" }`。
4. 收到 `AbortSignal` 时立即抛出 `AbortError`。

`App.tsx` 收到事件后：

- `text-delta` 追加到 `message.content`
- `part` 追加到 `message.parts`
- `MessageBubble` 先渲染 parts，再渲染最终文本

真实后端可以在当前事件上继续扩展：

```ts
export type StreamEvent =
  | { type: "message-start"; messageId: string }
  | { type: "text-delta"; delta: string }
  | { type: "reasoning-start"; id: string }
  | { type: "reasoning-delta"; id: string; delta: string }
  | { type: "reasoning-end"; id: string }
  | { type: "part"; part: AiPart }
  | { type: "message-end"; usage?: TokenUsage }
  | { type: "error"; message: string; retryable?: boolean }
```

扩展事件时，必须同步修改 `src/App.tsx` 的事件处理逻辑。

### 2.2 提示词分类

`classifyPrompt()` 位于 `src/lib/mock-model-provider.ts`，按关键词最多匹配 2 个场景：

| 提示词示例 | 匹配场景 | 展示组件 |
|---|---|---|
| 运行类型检查 | `tool` | Tool |
| 分析一下风险 | `reasoning` | Reasoning |
| 给我一个实施计划 | `plan` | Plan |
| 这些任务执行到哪了 | `task` | Task |
| 跑一下测试 | `test-results` | Test Results |
| 构建为什么失败 | `stack-trace` | Stack Trace |
| 展示终端输出 | `terminal` | Terminal |
| 让子 Agent 查依赖 | `subagent` | Subagent |
| 上下文用了多少 | `context` | Context |
| 这些结论有哪些来源 | `sources` | Sources |
| 加上行内引用 | `inline-citation` | Inline Citation |
| 列出改动文件 | `file-tree` | File Tree |
| 还有哪些任务在排队 | `task` + `queue` | Task + Queue |
| 怎么回退到检查点 | `checkpoint` | Checkpoint |
| 给我几个建议 | `suggestion` | Suggestion |
| 怎么切换模型 | `model-selector` | Model Selector |
| 输入区支持什么 | `prompt-input` | Prompt Input |
| 消息有哪些操作 | `message` | Message |
| 线程怎么滚动 | `chat` | Chat |

新增分类规则：

1. 在 `SCENARIO_RULES` 添加 `{ id, pattern }`。
2. 匹配规则越具体越靠前，避免“检查”这类过于宽泛的词抢占分类。
3. 如果希望一句提示词触发多个组件，保留多个匹配，但最多 2 个，避免界面过载。
4. 在 `src/lib/ai-scenarios.ts` 为该场景补充 `assistantParts` 和 `providerReply`。

`AiPart` 的完整定义在 `src/lib/ai-types.ts`。

## 3. 21 个组件与 part 映射

| AI Element | `AiPart.type` | 说明 |
|---|---|---|
| Chat | 无（容器） | 包裹消息列表，`role="log"` |
| Message | 无（容器） | 单条消息，`align="start" \| "end"` |
| Prompt Input | `prompt-input` | 输入框、附件 chip、发送按钮 |
| Suggestion | `suggestion` | 一键发送提示词 |
| Model Selector | `model-selector` | 模型与思考强度选择 |
| Reasoning | `reasoning` | 可折叠思考过程 |
| Chain of Thought | `chain-of-thought` | 步骤摘要 |
| Plan | `plan` | 执行前计划 |
| Task | `task` | 实际执行步骤 |
| Tool | `tool` | 工具名称、输入、输出、状态 |
| Confirmation | `confirmation` | 危险操作批准/拒绝 |
| Terminal | `terminal` | 命令与 stdout |
| Stack Trace | `stack-trace` | 错误与调用栈 |
| Test Results | `test-results` | 测试通过/失败 |
| Subagent | `subagent` | 子 Agent 任务与结果 |
| Context | `context` | 上下文窗口占用 |
| Sources | `sources` | 来源列表 |
| Inline Citation | `inline-citation` | 句内引用 |
| File Tree | `file-tree` | 新增/修改/删除文件 |
| Queue | `queue` | 待办与已完成 |
| Checkpoint | `checkpoint` | 可回退检查点 |

新增 part 时：

1. 在 `src/lib/ai-types.ts` 添加联合类型。
2. 在 `src/components/ai/ai-elements.tsx` 添加组件。
3. 在 `src/components/ai/ai-part-view.tsx` 添加 switch 分支。
4. 在 `src/lib/ai-scenarios.ts` 添加示例场景。
5. 更新本文档的映射表。

## 4. 真实后端流式接口

建议端点：

```http
POST /api/chat/stream
Content-Type: application/json
Accept: text/event-stream
```

请求体：

```json
{
  "conversationId": "conv_123",
  "model": "nova-2.0",
  "messages": [
    { "role": "user", "content": "运行类型检查" }
  ]
}
```

提示词分类由后端模型或规则完成，不要求前端传入场景 id。前端只负责把返回的 `part` 渲染成组件。

响应使用 SSE：

```text
event: message-start
data: {"messageId":"msg_1"}

event: reasoning-start
data: {"id":"reason_1"}

event: reasoning-delta
data: {"id":"reason_1","delta":"先检查依赖版本..."}

event: reasoning-end
data: {"id":"reason_1"}

event: text-delta
data: {"delta":"我可以帮你运行类型检查。"}

event: part
data: {"part":{"type":"tool","name":"runCommand","input":"pnpm exec tsc --noEmit","state":"running"}}

event: part
data: {"part":{"type":"tool","name":"runCommand","input":"pnpm exec tsc --noEmit","output":"✓ 0 errors","state":"done"}}

event: message-end
data: {"usage":{"inputTokens":1280,"outputTokens":86}}

event: done
data: {}
```

约定：

- 所有 `data` 都是单行 JSON，避免 SSE 多行解析问题。
- `text-delta` 只传输增量，不要重复完整文本。
- `part` 用于结构化组件。同一个 `id` 的 part 可以多次下发以更新状态。
- `error` 事件必须带 `retryable`，前端据此显示“重试”或“联系支持”。
- 每 15 秒发送一次 `: ping` 注释，保持代理连接。
- 客户端断开时，服务端应停止生成并释放模型资源。

## 5. 取消与错误

客户端已有 `AbortController`：

```ts
const controller = new AbortController()
abortRef.current = controller

for await (const event of provider.streamChat({
  messages,
  model,
  signal: controller.signal,
})) {
  // ...
}
```

停止时调用：

```ts
abortRef.current?.abort()
abortRef.current = null
```

后端应：

- 监听请求的 `close` 或 `aborted` 事件。
- 停止上游模型调用。
- 保留已生成内容，允许前端标记“已停止”。
- 不要因为取消而写入失败日志。

错误分类：

| 类型 | 前端行为 |
|---|---|
| 网络中断，可重试 | 保留用户输入，显示“重试” |
| 模型超时，可重试 | 显示“重试”与简短说明 |
| 权限/额度不足 | 显示明确原因和升级入口 |
| 内容安全拦截 | 显示固定文案，不暴露内部规则 |
| 未知错误 | 显示“生成失败”，记录 trace id |

## 6. 会话与模型接口

建议补齐：

```http
GET  /api/conversations
POST /api/conversations
GET  /api/conversations/:id
PATCH /api/conversations/:id
DELETE /api/conversations/:id
POST /api/conversations/:id/messages
GET  /api/models
```

`GET /api/models` 返回：

```json
{
  "models": [
    { "id": "nova-2.0", "name": "Nova 2.0", "description": "平衡速度与质量" },
    { "id": "nova-2.0-mini", "name": "Nova 2.0 Mini", "description": "轻量快速" }
  ]
}
```

消息持久化建议保存 `parts` 原始 JSON，而不是只保存渲染后的文本，否则刷新后无法恢复 Reasoning / Tool / Sources。

## 7. 接入真实 Provider 的步骤

1. 新建 `src/lib/http-model-provider.ts`，实现 `ModelProvider`。
2. 用 `fetch` 调用 `POST /api/chat/stream`，把 `signal` 透传。
3. 解析 SSE：`text-delta` 追加到 `content`，`part` 追加到 `parts`。
4. 在 `src/App.tsx` 中把 `mockModelProvider` 替换为 `new HttpModelProvider()`。
5. 保留 `MOCK` 开关或环境变量，方便离线演示。
6. 用 21 类提示词逐项回归，确认组件没有因真实 part 结构变化而崩溃。

推荐保留 Mock 作为测试夹具：

```ts
const provider =
  import.meta.env.VITE_USE_MOCK === "true"
    ? mockModelProvider
    : new HttpModelProvider()
```

## 8. 安全与可观测性

- 不要把模型 API Key 放在前端；前端只调用自己的后端。
- 对 `messages` 做长度限制和内容校验。
- 记录 `conversationId`、`messageId`、`traceId`、模型、耗时、token 用量。
- 对工具调用做服务端白名单；`Confirmation` 只是 UI，不是安全边界。
- SSE 代理需要关闭缓冲，设置 `X-Accel-Buffering: no`。
- 错误响应不要回传上游堆栈，前端只展示用户可理解的信息。

## 9. 与官方 AI Elements 的关系

官方 AI Elements 是 21 个可复制的 pattern，不是 npm 包。本项目已经接入官方基础组件（从 shadcn registry 的 `radix-rhea` 版本下载并适配）：

| 官方基础组件 | 文件 |
|---|---|
| `message` | `src/components/ui/message.tsx` |
| `bubble` | `src/components/ui/bubble.tsx` |
| `trace` | `src/components/ui/trace.tsx` |
| `collapsible` | `src/components/ui/collapsible.tsx` |
| `input-group` | `src/components/ui/input-group.tsx` |
| `attachment` | `src/components/ui/attachment.tsx` |
| `message-scroller` | `src/components/ui/message-scroller.tsx` |

额外依赖：

- `@shadcn/react`：官方 `MessageScroller` primitive
- `radix-ui`：官方 `Collapsible` 和 `Slot`
- `@base-ui/react`：未使用；当前采用 Radix 版本
- `streamdown`：官方 Markdown 渲染
- `motion`：消息入场动画
- `shiki`：已安装，供后续官方高亮 CodeBlock 使用

`src/components/ai/ai-elements.tsx` 现在是 **pattern 组合层**：

- `Chat` → 官方 `MessageScroller` + `MessageScrollerItem`
- `Message` / `Bubble` → 官方 `message` / `bubble`
- `PromptInput` → 官方 `input-group` + `attachment`
- `Reasoning` / `Tool` / `Plan` / `Task` / `TestResults` / `Subagent` / `Queue` / `Checkpoint` → 官方 `trace`
- `Suggestion` / `ModelSelector` → 官方 `button` + `dropdown-menu` 组合
- `Terminal` / `StackTrace` / `Context` / `Sources` / `InlineCitation` / `FileTree` → 目前是本地组合，因为官方没有独立基础组件；它们仍使用官方 `Button`、`Badge`、`Trace`、`CodeBlock` 等 primitives
- 助手文本 → 官方 `streamdown` Markdown
- 消息入场 → `motion/react`
- Tool / Terminal / Stack Trace → 官方 `CodeBlock`

### 逐字复制的限制

官方文档里的 21 个 demo 不能原样复制进 Vite 项目，原因包括：

- demo 依赖 `createChat`、`useChat`、`IconPlaceholder`、`MessageAnimations` 等 docs-only 模块
- 部分示例使用 Tailwind 4 语法（`ring-3`、`wrap-break-word`、`in-*`、`data-open`）
- 部分示例依赖 AI SDK 的 `UIMessage` / transport
- 部分 pattern 没有独立基础组件，官方本身也是组合代码

当前实现保留了官方基础组件、pattern 结构和主要 JSX，替换了 docs-only imports 和 Tailwind 类，以保证项目能实际运行。若要求“逐字源码”，需要先在项目里复刻 shadcn docs 的 demo 运行环境。

后续如果要逐字替换成官方 pattern 页面里的示例：

1. 保持 `ai-elements.tsx` 的导出名不变，例如 `Reasoning`、`Tool`、`PromptInput`。
2. 保持 `AiPartView` 的 props 映射不变。
3. 从 https://ui.shadcn.com/docs/ai-elements 复制对应 pattern 源码，按 `radix-rhea` 版本安装它声明的基础组件。
4. 官方 pattern 可能带 `"use client"`、AI SDK 类型和 `motion/react`；在 Vite 中按本项目 `AiPart` 类型适配。

## 10. 接入检查清单

- [ ] `streamChat` 支持 `AbortSignal`
- [ ] 首个 token 前有 loading / typing 状态
- [ ] 文本增量不会重复
- [ ] `Reasoning` / `Tool` / `Plan` 等 part 有稳定 id
- [ ] 刷新后能从持久化消息恢复 parts
- [ ] 失败时可以重试，且保留用户输入
- [ ] 移动端 390px 无横向溢出
- [ ] 21 类提示词都能触发对应组件
- [ ] `npm run build` 通过
