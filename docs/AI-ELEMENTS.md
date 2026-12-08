# NovaKit AI Elements 界面底座

本轮把任务工作台的消息、工具行和输入框整理成可独立组合的组件。老聊天、OpenUI 教学卡和任务成果流程继续保留；这不是替换模型框架，也不改变后端协议。

## 怎么看

- 打开工作台 `/workbench/`，进入任意任务，默认看到「对话」。发一条普通消息后，再输入「查看任务成果」检查实际只读工具轨迹。
- 打开 `/components/#ai-elements` 查看同源组件。可切换普通、长文本、等待和发送未确认状态，切换无工具、工具完成或失败，选择宽版或窄版。这里是**离线示例**：输入会在页面回显，不会发起真实对话、工具调用或产物运行。
- 窄宽切换约束的是示例面板宽度，不把浏览器模拟当作实体设备。工作台的容器宽度决定输入辅助操作是直出还是收入「更多」，不是简单看全窗宽度。

## 官方参考与取舍

以 [shadcn/ui AI Elements](https://ui.shadcn.com/docs/ai-elements) 官方文档为准，用项目已有的 Radix 版基础组件组合。不是直接安装旧的 Vercel AI Elements 注册表，也没有引入 AI SDK/Next.js 的流式协议。

| 参考 | NovaKit 怎么用 | 本轮不带入 |
|---|---|---|
| [Prompt Input（Radix）](https://ui.shadcn.com/docs/ai-elements/radix/prompt-input) | 复用本库 Input Group、文本区与底部操作区；保留提交、中文 IME、Enter 发送和 Shift + Enter 换行 | 先不加附件、模型或推理强度选择及工作目录。没有对应后台时不摆假入口 |
| [Message（Radix）](https://ui.shadcn.com/docs/ai-elements/radix/message) | 复用统一消息外壳；用户内容和助手内容分开，助手可以插入工具活动、状态与失败提示 | 不根据样式宣称 token 流，也不渲染任意 HTML 或模型内部推理 |
| [Tool（Radix）](https://ui.shadcn.com/docs/ai-elements/radix/tool) | 用可展开行查看后端允许显示的工具名、完成／失败结果和摘要。点击展开是本地界面动作 | 无任意命令输入、工具授权面板或私有参数；展示不触发下一次调用 |

## 组件与状态放在哪

| 层 | 负责什么 | 入口 |
|---|---|---|
| 共用展示层 | 显示角色消息、工具摘要、输入组容器。接收结构化参数和插槽，不自行调用 API | [workbench-elements](../src/components/ai/workbench-elements.tsx) |
| 工作台对话 | 键盘、草稿、提交、轮询、已保存轮次、工具焦点以及未确认发送的对账逻辑 | [workbench-conversation](../src/workbench/workbench-conversation.tsx) · [任务对话请求](../src/workbench/workbench-conversation-api.ts) |
| 组件库 | 使用同一展示层；状态切换、示例内容与本地回显都只在当前页面内 | [工作台组件示例](../src/components/workbench-elements-gallery.tsx) |
| 后端与成果 | SQLite 保存任务对话和成果；Agno 执行本地确定性模型和只读工具。成果生成、差异、审阅属于另一条独立路径 | [后端](../backend/workbench_conversation.py) · [运行与 API 指南](WORKBENCH.md) |

输入区只有对话页的「发送」会提交对话。通过「转到生成成果」只是换视图，不发送、不清除原草稿。「工具活动」默认折叠；显示调用结果是后端已发生的记录，不代表展开组件在调工具。没有工具的轮次不显示工具卡。工作台在网络错误后继续用现有消息 ID 对账和安全重试，组件库的「发送未确认」只演示状态说明，不模拟一次网络请求。

### 以后怎么扩展

1. 改消息气泡、工具抽屉或 Input Group 外观，先改共用展示组件，再在 `/components/#ai-elements` 验证普通、长文本、失败和 320/390px 窄布局。
2. 增加动作前，先决定它是纯视图动作、对话发送还是独立成果任务；有实际语义再加到工作台，不把组件库回显接到后端。
3. 新工具必须先定义公开结果字段与失败状态。不要直接透传工具参数、内部日志或大段未净化输出。
4. 改提交逻辑要验证中文输入法保护、切换模式不发送、回执丢失时对账、原消息 ID 重试，以及原成果／审阅流程。真实机、网络模型、长上下文或逐字流式输出都不是这一版的验收承诺。

该组件层随当前工作台源码公开。源码公开不代表应用已生产部署；见 [项目索引](PROJECT-INDEX.md)。
