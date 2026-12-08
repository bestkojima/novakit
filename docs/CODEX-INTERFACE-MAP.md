# NovaKit：Codex 参考画面逐屏对照

这次改动先对齐使用顺序：**进入项目中的一条任务 → 像普通对话一样多轮沟通 → 在回答旁查看工具做了什么 → 需要时明确切换生成成果 → 打开变更并审阅。** 不把“每次发消息都生成 Markdown”当作默认体验，不提前删界面。

## 证据与界线

- **原版画面：**使用已核对的 OpenAI 官方发布页、白皮书和移动端原图链接。表格明确区分“官方说明”和“公开截图”；它们反映发布日期中的产品，不代表当前账户或当前版本。
- **实时原版：**本次没有在云端打开可交互的 Codex 桌面界面，也没有创建 Codex／Codex Cloud 任务；没有源屏的控件不宣称像素级或功能同等。审批、工具错误、空态及当前版本布局等仍需实际原版画面核对。
- **复刻实拍：**只收录自己运行 NovaKit 得到的截图，不把参考图片保存到项目。图中示例使用本地确定性运行器，不是 Codex 返回。屏与屏之间的迁移以状态图、源码、测试为准，不由单张完成态截图推导。
- **两条后端路径：**对话走 FastAPI + Agno 的本地确定性模型与受限只读工具；成果生成仍走工作台原来的本地 Markdown 路径。没有联网模型、任意终端命令、远程机器、Git 修改／提交或真实权限面板。

## 逐屏对照

| 编号／画面 | 原版证据中能看到／确认什么 | NovaKit 一一对应 | 不声称对齐的地方 |
|---|---|---|---|
| **D1 项目和任务** | [桌面发布说明：按项目组织多条线程](https://openai.com/index/introducing-the-codex-app/#work-with-multiple-agents-in-parallel)（说明）；[移动项目选择原图](https://developers.openai.com/images/blog/mastering-codex-remote-for-engineering.jpg)（画面）：文件夹式项目入口在最近项目之上 | 左侧项目与任务列表；选择后加载该任务，并保留项目分组。桌面任务内容留在同屏中栏 | 不映射远程主机、worktree 或仓库分支，不替用户建立真实 Codex 任务 |
| **D2 任务对话** | [持久线程，白皮书第 6 页](https://cdn.openai.com/pdf/8a9f00cf-d379-4e20-b06f-dd7ba5196a11/OAI_WhitePaper_Codex-maxxing26.pdf#page=6)（说明和置顶线程侧栏截屏）；[移动线程原图](https://developers.openai.com/images/blog/mastering-codex-remote-side-chat.jpg)（画面）：任务中的自然语言回答与侧聊入口 | 进入任务默认是「对话」，用户消息、Nova 回复和相关工具活动按轮展示；换任务不混入另一条任务的历史 | 没有 Codex Side Chat、跨任务记忆、分支会话；不根据原版截图猜并发消息、历史截断细节 |
| **D3 工具活动** | [移动线程原图](https://developers.openai.com/images/blog/mastering-codex-remote-side-chat.jpg)可见回答旁的可折叠动作摘要，摘要只说改了几个文件、跑了几项命令。不把它当作桌面工具行或审批／错误的逐态证据 | 界面只从后端返回的实际可公开工具事件生成工具活动，可展开看结果。无工具的回复不造工具卡 | 不展示模型内部推理或默认伪造工具调用；不克隆真实 shell、网络、审批及其权限 |
| **D4 输入器** | [官方移动输入原图](https://developers.openai.com/images/blog/mastering-codex-remote-skills-plugins.jpg)可见内联技能／插件标签、附件、设置与发送控件；[白皮书第 9 页](https://cdn.openai.com/pdf/8a9f00cf-d379-4e20-b06f-dd7ba5196a11/OAI_WhitePaper_Codex-maxxing26.pdf#page=9)描述追问与引导（说明） | 底部有输入区，默认发对话；明确选「生成成果」才进入原来的成果生成路径，区分两种意图 | 未复刻原版队列和 steering、技能／插件 chips、工作目录和模型选择。不能把两种模式理解成原版存在同名开关 |
| **D5 右侧产物与变更** | [白皮书第 24 页](https://cdn.openai.com/pdf/8a9f00cf-d379-4e20-b06f-dd7ba5196a11/OAI_WhitePaper_Codex-maxxing26.pdf#page=24)同屏显示右对齐的用户消息、进度提示、后续追问与可打开的产物卡，右栏保留产物预览；[官方新版评审介绍](https://openai.com/index/devday-2026-recap/#code-review)描述变更与评论；[移动行内评审原图](https://developers.openai.com/images/blog/mastering-codex-remote-inline-review.jpg)可见路径、增删计数、行号和固定到某一行的评论。 | 任务与产物保留同屏；右侧可切预览／变更／审阅。变化是该任务两次 Markdown 产物的真实内容差异 | 不是 Git diff，无法行级评论或改写仓库。没有动作授权时不会执行提交、推送或发布 |
| **M1 平板／手机** | [官方移动使用指南](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)及上述项目、线程、评审截图。它们是手机证据，**不是官方平板原版截图** | 宽屏并排；窄屏用项目、任务、成果、日志四个面板逐个展示，同一任务内容保持关联 | 不把浏览器视口测试写成实体 iPad 或 Android 验收，也不从手机图伪造官方平板布局 |

## NovaKit 本次截图索引

六张图均从构建后的 NovaKit 通过本地 FastAPI、SQLite 实拍。同一任务依次经过空白对话、多轮对话、展开工具活动和查看新旧草稿差异。N0 的**对话为空**，右栏仍可显示这个任务预先生成的成果；空对话和无成果不是同一状态。N4、N5 是 Chromium 视口，不是实体设备。

| 图 | 本图指到的区域 | 审阅要点 |
|---|---|---|
| [N0 桌面空对话](codex-interface-assets/00-empty-thread.png) | 中栏标题下面的「对话」选中态、空态提示和底部输入 | 进入任务先对话；原版相同空态未核实，不声称同样控件布局 |
| [N1 桌面多轮对话](codex-interface-assets/01-task-thread.png) | 中栏的用户消息、Nova 收到上轮内容后的回复；底部输入仍在 | 一条任务里的后续要求可继续，不需要为每次回复生成一份文件 |
| [N2 行内工具已展开](codex-interface-assets/02-inline-tool.png) | 最后一轮 Nova 旁的「工具活动」，展开后显示只读成果查询和结果 | 查询已有的同任务成果；记录来自一次真实 Agno 工具调用，不是演示动画 |
| [N3 成果差异](codex-interface-assets/03-artifact-review.png) | 中栏「生成成果」及两次运行卡，右栏「变更」标签内的增删行 | 同一任务两版真实本地产物；不是仓库代码差异。审阅是相邻标签，图中并非已打开审阅表单 |
| [N4 平板任务面板](codex-interface-assets/04-tablet.png) | 顶部四面板导航、当前任务、底部对话输入 | 820px 视口，用导航切到成果，任务面板没有硬塞右栏 |
| [N5 手机任务面板](codex-interface-assets/05-phone.png) | 窄屏任务头部、同任务纵向消息、输入和面板入口 | 390px 视口，不把窄屏截图当原版手机实现或实体机验收 |

<details>
<summary>展开六张 NovaKit 实拍截图</summary>

![N0：桌面任务的对话空态](codex-interface-assets/00-empty-thread.png)

![N1：同一桌面任务的多轮对话](codex-interface-assets/01-task-thread.png)

![N2：展开实际查询当前任务成果的工具活动](codex-interface-assets/02-inline-tool.png)

![N3：明确切到生成成果，右栏展示两次运行的逐行差异](codex-interface-assets/03-artifact-review.png)

![N4：820px 平板视口的任务对话](codex-interface-assets/04-tablet.png)

![N5：390px 手机视口的任务对话](codex-interface-assets/05-phone.png)

</details>

上一版 [工作台标注图](WORKBENCH-STATE-MACHINES.md#截图索引) 仍可用于找项目、成果和日志入口，不能代替本次对话实拍。

## 界面状态的变化

以下状态机补充 [工作台第一版](WORKBENCH-STATE-MACHINES.md)。原有项目／任务创建、成果运行卡、日志和审阅语义保留；新增的是对话轨道及其工具详情。

### 对话与输入模式

```mermaid
stateDiagram-v2
    state "任务对话" as Chat
    state "成果生成" as Artifact
    [*] --> Chat : 打开任务
    Chat --> Artifact : 明确选择生成成果
    Artifact --> Chat : 切回对话
    Chat --> Chat : 发送一条任务消息
    Artifact --> Artifact : 提交一次成果运行
```

| 触发 | 守卫／结果 | 恢复与隔离 |
|---|---|---|
| 打开一条任务 | 默认面板用于普通对话，先读取其消息 | 按任务保留已提交轮次；刷新从后端恢复已保存内容。模型最多读取同任务最近 6 个已完成来回、合计 12,000 字符，不是 token 数 |
| 发对话消息 | 提交给对话端点；不会默认触发产物生成 | 同任务同消息 ID、同文本的再次提交由后端返回原轮次，同 ID 不同文本返回 409；同任务不能同时发起第二条未完成的对话。前端 Enter 发送、Shift + Enter 换行，并避开输入法合成时误发 |
| 切换生成成果 | 走独立运行接口与原来的步骤和日志 | 有产物后可在右栏审阅；不会把审阅结果伪装为一条模型回复 |

未收到 POST 确认时，先尝试读取该任务的已保存消息；仍不确定时呈现「重试发送」，重复原 ID 和原文本。待确认请求写入当前标签页的 sessionStorage，和一般草稿不同；刷新后先对账，不自动重发。成果运行并没有同样的发送编号保障。

### 对话回复与行内工具

```mermaid
stateDiagram-v2
    state "尚未确认接收" as Unknown
    state "排队等待回复" as Waiting
    state "正在回复" as Running
    state "该轮完成" as Done
    state "该轮失败" as Failed
    [*] --> Waiting : 提交被接收
    [*] --> Unknown : 发送后未拿到确认
    Unknown --> Waiting : 查到同 ID 或原 ID 重试成功
    Unknown --> Done : 查到同 ID 已完成
    Unknown --> Failed : 查到同 ID 已失败
    Waiting --> Running : 工作器开始
    Running --> Done : 回复已保存
    Waiting --> Failed : 服务重启或停止
    Running --> Failed : 执行失败或服务重启
    state "工具活动折叠" as Collapsed
    state "工具活动展开" as Expanded
    Collapsed --> Expanded : 手动打开有工具记录的行
    Expanded --> Collapsed : 手动收起
```

| 触发 | 守卫／结果 | 恢复与隔离 |
|---|---|---|
| 后端回复／正在运行 | 以 queued／running／completed／failed 状态为准，活跃时每隔约 480ms 读取，可能跳过极短状态，不是逐字 SSE | 刷新能找回已保存轮次；不把失败回复计作正常上下文 |
| 有持久化工具记录 | 以「查看任务成果」触发只读 SQLite 查询，在所属回复中展示工具名称和公开摘要，可展开 | 没真实记录时不渲染；不把模型的工具参数或内部思考暴露在 UI 中 |

### 右栏和不同屏宽

```mermaid
stateDiagram-v2
    state "当前无产物" as Empty
    state "显示所选产物" as Result
    state "检查预览／变更／审阅" as Review
    [*] --> Empty
    Empty --> Result : 有已生成产物
    Result --> Review : 打开对应标签
    Review --> Result : 选择另一轮产物
    Result --> Empty : 切到无产物任务
    Review --> Empty : 切到无产物任务
```

| 触发 | 守卫／结果 | 恢复与隔离 |
|---|---|---|
| 宽屏 | 大于 900 CSS px 保留桌面项目／任务／成果三栏 | 选择产物不改变对话历史 |
| 窄屏 | 不大于 900 CSS px 使用四个面板入口；一次只显示一个 | 回到任务面板仍是同任务。只读日志仍归成果运行，不等于对话工具行 |
| 无产物／切产物 | 无产物显示引导；选择已有版本后可预览、比对或审阅 | 仍使用原工作台的下载和审阅逻辑，不支持真实代码变更或发布 |

## 实现与验收入口

- [产品需求摘要](PRODUCT-REQUIREMENTS.md)
- [工作台页面](../src/workbench/workbench-app.tsx) · [任务对话组件](../src/workbench/workbench-conversation.tsx) · [任务对话请求](../src/workbench/workbench-conversation-api.ts) · [成果请求](../src/workbench/workbench-api.ts) · [样式与断点](../src/workbench/workbench.css) · [输出与审阅](../src/workbench/workbench-review.tsx)
- [FastAPI 工作台实现](../backend/workbench.py) · [任务对话后端](../backend/workbench_conversation.py) · [任务对话 API 用例](../backend/tests/test_workbench_conversation.py)
- [新版任务对话浏览器用例](../e2e/workbench-conversation.spec.ts) · [原有成果回归用例](../e2e/workbench.spec.ts) · [任务导航回归用例](../e2e/workbench-navigation.spec.ts)

| 已验证 | 证据与范围 |
|---|---|
| 新版后端 **4/4** | 实跑任务对话 API 测试：实际 Agno 收到同任务历史和真实只读工具结果，消息 ID／忙碌保护、上下文截限与重启中断；1 条既有 TestClient 弃用提示 |
| 新版浏览器 **5/5** | 独立走 Chromium → Vite → FastAPI → Agno：默认多轮对话、同任务历史、普通消息无工具行、真实查询成果、刷新与切任务隔离、390／820px；人为中断时既验证未送达后使用同一 ID 重试，也验证已送达但回执丢失时用 GET 找回且不重发 |
| 受影响回归 **12/12 浏览器、7/7 后端** | 独立复核涵盖上述对话用例、原成果流程、旧入口与导航；原流程能从「生成成果」打开并在刷新后找回。后端合计含任务对话与原工作台 |
| 全量浏览器 **61/61** | 两个本地服务同时运行，覆盖独立聊天、组件库、工作台、成果与任务对话；不与上面的子集累加 |
| 持久化复查 | 用交付启动脚本跨目录重启同一 SQLite，任务与对话 ID、工具活动、日志顺序、审阅和产物 SHA-256 不变；换空数据库则无记录 |
| 全量后端 **11/11** | 集成检验：包含新版任务对话 4 项及原有后端 7 项；与独立回归有重叠，不累加 |
| 仍未验证 | 真实线上模型、逐字流式输出、实体手机和平板、原版 Codex 缺证的错误／审批／空态 |
