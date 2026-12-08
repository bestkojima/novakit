# NovaKit 工作台第一版：界面截图与状态机

> 本页保留为 `016bc76` 的第一版基线；新版中央对话和工具轨迹见 [任务对话版逐屏对照](CODEX-INTERFACE-MAP.md)。

这份文档给使用者和维护者共用。先按截图识别区域，再查对应的状态图和恢复条件。工作台的主线为「项目 → 任务 → 运行 → 产物 → 审阅 → 下一轮」。

本版连接本地 FastAPI/SQLite，以本地规则生成并检查 Markdown **方案草稿**。步骤和日志来自后端实际动作，但不执行草稿里的清单，不调用网络模型，不开放终端输入，不向用户仓库写入。聊天的 AG-UI / Agno 和组件库仍是独立入口。

## 截图索引

截图是在浏览器操作真实本地工作台时截取的页面快照；桌面样例处于已完成状态。标记指出控件位置，不表示一张图展示了所有状态；失败、空态和保存中等状态查下文。

![桌面：项目、任务、成果与日志分区](state-machine-assets/01-desktop-annotated.png)

| 标记 | 区域 | 可观察的变化 |
|---|---|---|
| **A** | 项目与任务列表 | 加载、空态、创建、切换、任务状态 |
| **B** | 顶栏与任务头部 | 应用跳转、当前项目／任务、任务状态 |
| **C** | 运行卡片 | 原始指令、第几次运行、执行步骤和产物入口 |
| **D** | 指令输入区 | 草稿、提交、等待下一次可提交 |
| **E** | 成果与审阅 | 预览、逐行变更、下载、审阅 |
| **F** | 只读执行日志 | 展开／收起，随所选运行切换 |

![平板：面板导航与任务区](state-machine-assets/02-tablet-annotated.png)

平板：**T1** 面板切换条，**T2** 当前任务区，**T3**「成果」入口。

![手机：同一任务的窄屏视图](state-machine-assets/03-phone-annotated.png)

手机：**P1** 任务头部，**P2** 运行卡，**P3** 指令输入区。

![审阅：标签、已保存决定与意见输入](state-machine-assets/04-review-annotated.png)

审阅：**R1** 成果标签，**R2** 已保存的审阅决定，**R3** 审阅意见输入。

## 1. 应用入口与响应式面板

**看 B、T1、T3、P1。** 工作台内切换面板不改变 URL，不清草稿，也不停止运行。

```mermaid
stateDiagram-v2
    state "聊天 /" as Chat
    state "组件库 /components/" as Gallery
    state "工作台 /workbench/" as Workspace
    state Workspace {
      state "任务" as Thread
      state "项目" as Projects
      state "成果" as Result
      state "日志" as Logs
      [*] --> Thread
      Thread --> Projects : 项目面板或打开创建表单
      Projects --> Thread : 选任务或创建任务成功
      Thread --> Result : 点成果或运行产物
      Thread --> Logs : 点日志
      Result --> Thread : 点任务
      Logs --> Thread : 点任务
      Projects --> Result : 点成果
      Result --> Logs : 点日志
      Logs --> Projects : 点项目
    }
    Chat --> Workspace : 打开任务工作台
    Workspace --> Chat : 顶栏聊天
    Workspace --> Gallery : 顶栏组件库
    Gallery --> Workspace : 地址或浏览器返回
```

| 事件 | 条件与结果 | 恢复／限制 |
|---|---|---|
| 宽度 >1120px／901–1120px | 标准／紧凑三栏；项目栏可收起，日志可在中央底部展开 | 成果仍在右栏 |
| 宽度 ≤900px | 「项目／任务／成果／日志」四个按钮直选，一个视口只显示一面板；平板和手机共用该模式 | 可直接切回，非覆盖式抽屉；极窄时品牌文字收起 |
| 点击应用链接 | 普通全页导航；聊天新增「打开任务工作台」，组件库未改 | 回工作台默认任务面板，项目／任务选中项尽量恢复；未提交草稿不恢复 |

源码：[页面和面板](../src/workbench/workbench-app.tsx)、[断点](../src/workbench/workbench.css)、[聊天入口](../src/components/chat/chat-header.tsx)。

## 2. 项目、任务列表及创建表单

**看 A。** 窄屏点「项目」。项目内只列该项目的任务；徽记取任务最近一次运行状态，不取成果栏当前所选版本。

```mermaid
stateDiagram-v2
    state "读取列表" as Loading
    state "列表就绪（可以为空）" as Ready
    state "编辑名称或标题" as Edit
    state "提交创建" as Sending
    state "列表读取失败" as ReadError
    state "创建失败" as CreateError
    [*] --> Loading
    Loading --> Ready : GET 成功
    Loading --> ReadError : GET 失败
    ReadError --> Loading : 刷新列表
    Ready --> Loading : 切换项目
    Ready --> Edit : 新建项目或任务
    Edit --> Ready : 取消
    Edit --> Sending : 非空且未提交中
    Sending --> Ready : 创建成功，选中新项
    Sending --> CreateError : 创建失败，保留表单
    CreateError --> Sending : 改正后重试
    CreateError --> Ready : 取消
```

| 事件 | 条件与结果 | 恢复／限制 |
|---|---|---|
| 创建 | 列表读到后启用按钮；表单自动聚焦，前端最多 80 字符，首尾空白不算内容。任务创建成功后打开新任务 | 提交时禁用表单的提交／取消按钮；失败不自动重发 POST |
| 选择 | 切项目先清旧任务选择；新列表优先恢复浏览器保存的选中 ID，不存在则取首项 | 旧请求取消或结果被丢弃。`localStorage` 只存选择，不存数据和草稿 |
| 列表加载失败 | 提示「刷新列表」；已知项目有活跃任务时，读取异常可有限自动重试 | 无项目／任务是空态，不是错误；不同浏览器不保证恢复同一选择 |

源码：[选择、创建](../src/workbench/workbench-app.tsx)、[列表和创建 API](../backend/workbench.py)。

## 3. 任务选择、输入和草稿

**看 C、D、P2、P3。** 新任务可发第一条指令，同任务运行中可先写下一条，不能并发再次提交。

```mermaid
stateDiagram-v2
    state "未选中任务" as NoTask
    state "读取任务" as Loading
    state "可写草稿／提交" as Editing
    state "正在发起" as Sending
    state "已有运行，可写但不可提交" as Active
    state "读取或提交错误" as Error
    [*] --> NoTask
    NoTask --> Loading : 选择或创建任务
    Loading --> Editing : 记录已读且无活跃运行
    Loading --> Active : 记录已读且有活跃运行
    Loading --> Error : 读取失败
    Editing --> Sending : 运行任务或快捷键
    Sending --> Active : 服务端接收并返回新运行
    Sending --> Error : 请求失败，保留草稿
    Active --> Editing : 运行完成或失败
    Error --> Loading : 刷新任务
    Error --> Sending : 任务已读且可提交时人工重试
    Editing --> Loading : 切换任务
    Active --> Loading : 切换任务，旧运行继续
```

| 事件 | 条件与结果 | 恢复／限制 |
|---|---|---|
| 编辑／切换任务 | 草稿按任务 ID 保存于页面内存，最多 2000 字符；输入法组合中不会触发快捷键发送 | 同页切回可恢复；刷新、离开页面不会保留 |
| 发起 | 任务已读、非空、无活跃运行和待完成的发起请求；支持 Ctrl／Cmd + Enter | 接收成功只清仍等于已提交文本的草稿；发起时新写内容保留 |
| 发起结果不确定 | 保留草稿，提示刷新任务 | 没有发起幂等键或自动重发；先检查历史是否已接收，再手动决定是否重发 |

源码：[输入与发起](../src/workbench/workbench-app.tsx)、[请求与错误](../src/workbench/workbench-api.ts)。

## 4. 运行与轮询

**看 B、C、P2。** 每次请求生成独立运行 ID；任务状态来自最近一次运行。

```mermaid
stateDiagram-v2
    state "排队中 queued" as Queued
    state "运行中 running" as Running
    state "已完成 completed" as Done
    state "失败 failed" as Failed
    [*] --> Queued : HTTP 202，运行已登记
    Queued --> Running : 本地工作器开始
    Running --> Done : 检查并持久化产物
    Queued --> Failed : 服务退出或重启中断
    Running --> Failed : 异常或服务退出、重启中断
    Done --> [*]
    Failed --> [*]
```

| 事件 | 条件与结果 | 恢复／限制 |
|---|---|---|
| 创建运行 | 同任务仅一条活跃运行；后端检查加 SQLite 唯一索引防并发 | 冲突返回 409。完成或失败后可以新发一轮，不覆盖旧运行 |
| 轮询 | 选中任务活跃约每 450ms 读任务详情；当前项目有活跃任务约每 650ms 读列表，不是 SSE | 读取错误有限自动重试；可刷新。浏览器切任务会取消旧 GET，不取消工作器 |
| 浏览器关闭／后端重启 | 浏览器关闭不终止服务运行；重新进来读 SQLite；后端重启会把遗留未完成运行标记中断失败 | 无浏览器停止、自动续跑或分布式调度。需要时发新一轮 |

源码：[轮询](../src/workbench/workbench-app.tsx)、[执行与恢复](../backend/workbench.py)。

## 5. 执行步骤与日志

**看 C、F、P2。** 步骤与日志是后端运行的投影，不是模型内部推理。

```mermaid
stateDiagram-v2
    state "尚无执行记录" as Empty
    state "步骤排队" as Waiting
    state "当前步骤运行，有开始日志" as Current
    state "步骤完成，有结果日志" as StepDone
    state "全部步骤结束" as Done
    state "中断或异常，标记失败步骤" as Failed
    [*] --> Empty
    Empty --> Waiting : 获得运行记录
    Waiting --> Current : 开始第一步
    Current --> StepDone : 写入详情和日志
    StepDone --> Current : 开始下一步
    StepDone --> Done : 最后一步完成
    Waiting --> Failed : 服务中断
    Current --> Failed : 执行异常或服务中断
```

| 事件 | 条件与结果 | 恢复／限制 |
|---|---|---|
| 开始／完成步骤 | 正常顺序：整理任务要求 → 生成执行方案 → 检查并保存产物。工作器写入状态和日志，页面读出 | 轮询可跳过极短中间态；不以浏览器计时伪造百分比 |
| 查看日志 | 桌面可展开／收起，窄屏单独进日志面板；仅显示所选运行，尚无日志时显示空态 | 没有命令输入，不是终端。若旧失败卡没有产物，它也没有打开该轮日志的独立入口 |
| 遇到失败 | 失败卡与相关步骤保留；当前所选运行的日志显示后端已记录原因 | 可以刷新读回服务器状态，不会在日志区重跑 |

源码：[步骤与日志生成](../backend/workbench.py)、[步骤卡](../src/workbench/workbench-app.tsx)、[日志组件](../src/workbench/workbench-review.tsx)。

## 6. 产物版本、预览、变更和下载

**看 E、T3、R1。** 预览是 Markdown 源文本，不是渲染后的网页。

```mermaid
stateDiagram-v2
    state "没有选中运行" as NoRun
    state "待产物" as Waiting
    state "运行失败，无产物" as NoArtifact
    state "Markdown 预览" as Preview
    state "逐行变更" as Diff
    state "审阅标签" as Review
    [*] --> NoRun
    NoRun --> Waiting : 新运行被接收
    NoRun --> Preview : 选择已有产物的运行
    Waiting --> Preview : 产物保存
    Waiting --> NoArtifact : 运行失败
    Preview --> Preview : 下载或选择另一份产物
    Preview --> Diff : 点变更
    Preview --> Review : 点审阅
    Diff --> Review : 点审阅
    Review --> Diff : 点变更
    Diff --> Preview : 点预览或换运行
    Review --> Preview : 点预览或换运行
```

| 事件 | 条件与结果 | 恢复／限制 |
|---|---|---|
| 选版本 | 默认最近一轮；点有产物的历史卡切换，成果和日志同步。新运行被接收后会选中新轮次 | 换运行重置到预览标签；历史选择存于页面内存 |
| 看逐行变更 | 与发起时捕获的同一任务上一轮成功产物相比，首轮对空文本。旧版不因后续运行重算 | LCS 超限保留相同首尾，中段按删／增显示，不保证最小差异。非内容换行变化另有提示 |
| 下载 | 仅有产物时，从当前 Markdown 文本生成浏览器下载 | 不写服务器文件、不执行产物；不以点击来断言已在用户设备落盘 |

源码：[产物与对比基线](../backend/workbench.py)、[选择运行](../src/workbench/workbench-app.tsx)、[预览／差异／下载](../src/workbench/workbench-review.tsx)。

## 7. 审阅、失败重试与下一轮

**看 E「审阅」、R1–R3。** 请求修改只保存决定，不会自动重跑。

```mermaid
stateDiagram-v2
    state "不可审阅" as Disabled
    state "待审阅" as Pending
    state "正在保存" as Saving
    state "已通过" as Approved
    state "已请求修改" as Requested
    state "保存失败，保留意见与旧决定" as Error
    [*] --> Disabled
    Disabled --> Pending : 已完成且有产物
    Pending --> Saving : 通过或请求修改
    Saving --> Approved : 服务端保存通过
    Saving --> Requested : 服务端保存请求修改
    Saving --> Error : 请求失败
    Error --> Saving : 人工重试
    Approved --> Saving : 更新决定
    Requested --> Saving : 更新决定
```

| 事件 | 条件与结果 | 恢复／限制 |
|---|---|---|
| 保存决定 | 选中的运行已完成、有产物；意见可空，最多 1000 字符。提交时禁用按钮和输入 | 成功清掉新输入，另显示已保存的意见；空意见覆盖会清掉该轮旧意见 |
| 保存失败 | 显示错误，保留输入和上次决定 | 可人工重试。换轮次后未提交意见不跨轮保留 |
| 修改重跑 | 用户自己安排下一轮；仅当同任务上一轮**成功产物**要求修改且有意见，生成器才写入该意见 | 不自动汇总历史审阅，不改写旧运行 |

源码：[审阅组件](../src/workbench/workbench-review.tsx)、[审阅接口及生成器](../backend/workbench.py)。

## 维护与验收边界

按钮、徽记、图标、标题、分隔线等静态或派生控件归在所属面板，不独立持有一份运行状态。聊天和组件库保留，不把 AG-UI、会话上下文或长期记忆画到工作台路径里。

| 已验收的路径 | 暂不从测试推导 |
|---|---|
| 真实浏览器经 Vite 代理、FastAPI、独立 SQLite：新建项目与任务、切换并回来、刷新恢复、两轮运行、步骤和日志、预览与下载、差异、审阅写入与刷新恢复 | 不证明每个短暂中间态都被轮询捕获，也未做下载字节级验收；后端异常／重启另看 API 用例 |
| Chromium 请求中断：初次项目列表手动恢复、审阅保存失败保留意见并重试 | 运行轮询途中离线、发起运行 POST 是否已被接收等不确定结果、跨标签页同步不在该覆盖内 |
| Chromium 390／820px 面板切换、可操作及无横向溢出 | 非实体 Android／iPad、非屏幕阅读器验收 |
| 聊天和组件库入口回归 | 不等于旧功能全部重测 |

进一步查看：[运行说明和接口](WORKBENCH.md)、[浏览器用例](../e2e/workbench.spec.ts)、[导航回归](../e2e/workbench-navigation.spec.ts)、[后端用例](../backend/tests/test_workbench.py)。
