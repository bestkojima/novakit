# NovaKit 接口清单与联调契约

本页把可调用的本地接口、已验证的前端协议，以及尚未实现的生产接口分开。默认模式不联网、不调用模型。

# HTTP 与运行方式

- `GET /agui/health` → `{ok:true,scenarios:N}`；`POST /agui/agent` → `text/event-stream`。Vite 转发到本地演示服务 8789 的 `/health`、`/agent`，用 `npm run agui:server` 启动。JSON 不合法返回 400，未知路由返回 404。
- 默认 `/` 是本地模拟；`/?agui=trace&trace=/traces/linear-explorer.jsonl` 是录制回放；`/?agui=sse&url=/agui/agent` 走真实 HTTP/SSE 传输，但本地服务仍只回内置场景。URL 仅允许指定同源 `/agui/` 或 `/traces/` 路径。

# AG-UI 事件契约

```json
{"threadId":"thread-a","runId":"run-1","messages":[{"id":"msg-0","role":"user","content":"用交互图讲讲一次函数"}],"tools":[],"context":[],"state":{},"forwardedProps":{"model":"<所选模型 ID>"}}
```

- `RUN_STARTED` → `TEXT_MESSAGE_START/CONTENT/END`、工具事件、`CUSTOM` → `RUN_FINISHED`。`RUN_ERROR` 或未收到 `RUN_FINISHED` 即断流会报错，允许重新发送；`[DONE]` 不代替成功事件。
- 工具顺序：`TOOL_CALL_START/ARGS/END/RESULT`。`END` 只表示参数传完，`RESULT` 才表示结果已回；`CUSTOM tool.state` 补充 `running/done/error`。客户端保留同会话 ID，新建对话换 ID，不承诺生产续接或断线自动重连。

# OpenUI 互动卡与动作

```json
{"type":"CUSTOM","name":"novakit.openui","value":{"type":"openui","source":"root = LinearExplorer(\"一次函数：从两点还原直线\", 2, 1)"}}
```

- `source` 最多 4096 字符；官方 OpenUI Renderer 仅加载白名单组件。一次函数参数：标题 1–80 字符，`k,b` 为 -3 到 3 的整数，`k ≠ 0` 且 `|2k+b| ≤ 6`。滑杆、提示与判题在前端完成，不上传成绩。
- 旧版 A2UI 独立接收 `CUSTOM a2ui.operations`、`ACTIVITY_SNAPSHOT`；旧向量/步骤卡可以产生 `math.submit`，作为含 `blockId/value/correct/attempt` 的结构化聊天动作，而不是可信的服务端评分。平板工作板是会话内独立练习，不调用新增 API。

# 尚未实现

- 生产认证、服务端凭据、正式模型、跨刷新会话和作答保存、自动断线续接、服务端评分、题库或课标查询接口、学生学习记忆。真实密钥不要写入 `VITE_*`；先定义网关和权限边界。

代码入口：`scripts/agui-server.mts`、`vite.config.ts`、`src/lib/agui/{provider,reducer,sse}.ts`、`src/lib/surface/agui.ts`、`src/lib/lesson-catalog.ts`、`src/components/generative/openui-lesson.tsx`。
