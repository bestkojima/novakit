# AG-UI 接入说明

面向后续接手的人（或 AI）：这个项目跟 AG-UI 协议的关系、已经做了什么、还差什么。

**官方文档**：https://docs.ag-ui.com
**规范版本**：1.0（1.1 还是 draft）
**AI 友好入口**：`https://docs.ag-ui.com/llms.txt`（全站索引），任意页面加 `.md` 后缀取纯 Markdown

---

## 1. 一句话定位

AG-UI 是「Agent 后端 ↔ 用户界面」的事件协议。这个项目用它解决一个具体问题：

> 后端想展示的不只是文字，还有工具调用、任务清单、状态变化、思考过程。
> 这些用 OpenAI 的 `chat/completions` 表达不了，需要一个更宽的事件流。

## 2. 目录

```
src/lib/agui/
  types.ts       事件类型（手写子集，字段名与官方一致）
  mapper.ts      编码：AiPart → AguiEvent[]
  reducer.ts     解码：AguiEvent → StreamEvent + 内部状态
  fixtures.ts    测试固件：21 个场景编译成事件流 + 期望值
scripts/
  agui-replay.mts  CLI：打印事件流 / 全量断言 / 假 SSE 服务
  agui-agent.mts   CLI：用内存假 Agent 跑官方 client
```

**依赖现状**：`@ag-ui/core` 与 `@ag-ui/client` 已安装，但 `types.ts` 仍是手写子集（见 §8）。

## 3. 数据流

```
scenario.assistantParts            （项目自己的 AiPart 结构）
        │  toAguiEvents()          编码
        ▼
   AguiEvent[]                     （AG-UI 标准事件）
        │  createAguiReducer().push()   解码
        ▼
 { content, parts, uiParts }       （还原成 AiPart）
        │  deepEqual(还原结果, 原始数据)
        ▼
     往返无损
```

编码端在 `fixtures.ts:scenarioToEvents`，顺序与 `mockModelProvider` 一致：
**结构化卡片 → 正文 → 追问建议**。

## 4. 事件族对照（官方 8 族）

| 官方事件族 | 我们的实现 | 说明 |
|---|---|---|
| Runs and Steps（生命周期） | ✅ `RUN_STARTED` / `RUN_FINISHED` / `STEP_STARTED` / `STEP_FINISHED` | 首尾必须有 RUN_* |
| Text Messages | ✅ `TEXT_MESSAGE_START` / `CONTENT` / `END` | 正文按 12 字符切片 |
| Tool Calls | ✅ `TOOL_CALL_START` / `ARGS` / `END` / `RESULT` | `state` 走 CUSTOM |
| Reasoning | ✅ `REASONING_START` / `MESSAGE_START` / `CONTENT` / `MESSAGE_END` / `REASONING_END` | 耗时走 CUSTOM |
| State | ✅ `STATE_SNAPSHOT` / `STATE_DELTA` | 仅 plan / task / queue |
| Raw and Custom | ✅ `CUSTOM` | 13 种 part 走这里 |
| Activity | ❌ 未实现 | |
| Subagents | ❌ 未实现（`subagent` part 走 CUSTOM） | |
| Interrupts（人工确认） | ❌ 未实现（`confirmation` part 走 CUSTOM） | |

## 5. Part → 事件 映射表

| `AiPart.type` | 产生的事件 | 备注 |
|---|---|---|
| `text` | `TEXT_MESSAGE_START` → `CONTENT`×N → `END` | |
| `reasoning` | `REASONING_START` → `MESSAGE_START` → `CONTENT`×N → `MESSAGE_END` → `REASONING_END` | 有 `durationMs` 时追加 `CUSTOM reasoning.duration` |
| `chain-of-thought` | 每个 step 一对 `STEP_STARTED` / `STEP_FINISHED`，末尾 `CUSTOM` | |
| `plan` / `task` | `STATE_SNAPSHOT`（全 pending）+ 逐项 `STATE_DELTA` | key 形如 `plan:0` |
| `queue` | 同上，路径更深：`/queue:0/groups/0/items/1/status` | |
| `tool` | `TOOL_CALL_START` → `ARGS` → `END` → `RESULT` + `CUSTOM tool.state` | `toolCallId = call_<messageId>_<index>` |
| 其余 13 种 | 单条 `CUSTOM { name: part.type, value: part }` | confirmation / terminal / stack-trace / test-results / subagent / context / sources / inline-citation / file-tree / checkpoint / suggestion / model-selector / prompt-input |

**为什么 plan/task 要用 STATE_DELTA 而不是塞进 CUSTOM？**
因为强制消费端真的实现 JSON Patch 应用，往返断言才有意义。只存不算是过不了校验的。

**为什么 UI_ONLY 要单独分？**
`model-selector` / `prompt-input` 是纯前端交互组件，进 `uiParts` 不进 `parts`，否则会被当成 agent 输出渲染两遍。

## 6. Reducer 的两种输出

```ts
export type AguiStreamEvent =
  | { type: "text-delta"; delta: string }              // 正文
  | { type: "part"; part: AiPart }                     // 新增一张卡片
  | { type: "part-patch"; key: string; part: AiPart }  // 原地更新已有卡片
```

`part-patch` 是这套实现里最需要 UI 配合的一点：plan 的第 3 项从 pending → running → done 时，
不能再 push 一张新卡片，必须按 `key` 替换。

key 的形式：`plan:0`、`queue:1`、`tool:call_xxx`、`reasoning:reasoning_msg_x_0`。

## 7. 三条不变式（`--check` 会验）

1. **首尾**：第一个事件必须是 `RUN_STARTED`，最后必须是 `RUN_FINISHED`
2. **配对**：`TEXT_MESSAGE_START` = `END`、`TOOL_CALL_START` = `END`、`REASONING_START` = `REASONING_END`、`REASONING_MESSAGE_START` = `MESSAGE_END`
3. **run 标识一致**：所有带 `threadId/runId` 的事件必须属于同一组，防止串流

违反这三条的流，官方规范判定为 **整个 run 失败**，不是告警。

## 8. 与官方规范的差异清单

| 差异 | 影响 | 处理建议 |
|---|---|---|
| `types.ts` 是手写子集，没换成 `@ag-ui/core` 的类型 | 上游字段变化不会提醒你 | 接真后端前换成官方类型 + Zod 校验 |
| 官方无「思考耗时」字段 | 我们加了 `CUSTOM reasoning.duration` | 属扩展事件，官方允许 `CUSTOM`，但消费方需自己认 |
| `REASONING_MESSAGE_CHUNK`（紧凑写法）未实现 | 只能逐条 CONTENT | 真后端若用 chunk 需补 |
| `REASONING_ENCRYPTED_VALUE` 未实现 | 无法回传厂商加密推理上下文 | 多轮推理场景需要 |
| Activity / Subagents / Interrupts 未实现 | 进度、子 Agent、人工审批走不了标准事件 | 有需求时按官方事件族补 |
| state 的 key 用调用序号（`plan:0`） | 同一 run 里同类型多张卡片依赖顺序 | 改用稳定 id |
| 传输层手写 SSE | 没用到 `@ag-ui/encoder` | 可选替换 |
| UI 还不消费 `part-patch` | 界面只支持 append，卡片不会原地更新 | 接真后端前必须补 |

## 9. 怎么验

```bash
npm run agui:replay -- plan        # 打印单个场景的事件流
npm run agui:replay -- --check     # 21 个场景全量往返断言
npm run agui:replay -- --sse 3001  # 起假 SSE 服务，供官方 HttpAgent 直连
npm run agui:agent -- --all        # 用内存假 Agent 跑官方 client，比对正文长度
```

当前基线（数据未变时应一致）：

```
21/21 通过 · 共 227 个事件
provider:smoke 4/4、agui:agent 21/21
```

任一处映射丢字段，`--check` 会直接 FAIL 并指出是 `part 往返不一致` 还是 `正文往返不一致`。

## 10. 接真后端的步骤

1. 后端按规范输出 SSE（`data: {...}\n\n`），事件族见 §4
2. 前端把 `scenarioToEvents` 换成 `HttpAgent`：

```ts
import { HttpAgent } from "@ag-ui/client"

const agent = new HttpAgent({ url: "https://你的后端/agent", headers: {} })
const subscriber = { onEvent: ({ event }) => reducer.push(event) }
await agent.runAgent({ runId: crypto.randomUUID() }, subscriber)
```

3. `App.tsx` 里消费 `part-patch`：按 key 找到已有 part 替换，而不是 `[...parts, part]`
4. 跑 `--check` 与 `agui:agent`，确认基础不变式没破

## 11. 排查常见现象

| 现象 | 大概率原因 |
|---|---|
| `--check` 报「part 往返不一致」 | mapper 加了事件但 reducer 没对应分支，或字段名拼错 |
| 报「START/END 不成对」 | 某条分支 return 时漏了 END |
| 报「run 标识不一致」 | 事件里混了别的 threadId/runId |
| 界面出现两张同样的卡片 | 该 part 既走了 `part` 又走了 `part-patch`，UI 没按 key 更新 |
| 界面少了某张卡片 | 落进了 `UI_ONLY`，或者 CUSTOM 的 name 没在消费端处理 |
