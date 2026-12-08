# 工作台布局：对话优先与按需检查器

这次只调整工作台布局，不改模型、消息 API、SQLite 或成果生成流程。设计依据：[官方发行包 REA 布局分析](CODEX-REA-LAYOUT.md)。

## 成果检查器

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Side : 从标题栏打开成果或点运行产物
    Side --> Expanded : 展开成果
    Expanded --> Side : 还原成果
    Side --> Closed : 关闭成果
    Expanded --> Closed : 关闭成果
```

- 桌面默认只有项目／任务导航和主对话，不预占右侧栏。需要文件时打开成果，继续使用预览、差异和审阅。
- 展开检查结果不等于切换任务；还原／关掉后应回到同一对话、相同草稿和位置。
- 窄屏仍通过项目、任务、成果、日志面板切换；不是将三栏硬塞进同一屏。

## 输入器

```mermaid
stateDiagram-v2
    [*] --> Regular
    Regular --> Compact : 输入组件自身容器变窄
    Compact --> More : 点更多查看次要动作
    More --> Compact : 选择或关闭
    Compact --> Regular : 容器恢复宽度
    More --> Regular : 容器恢复宽度
```

输入组件自身的断点是 704 CSS px：低于它时，把「转到生成成果」和换行提示归入「更多」。主要输入与发送始终保留。切换到「生成成果」只改变操作界面，不会自动发起运行。重点验证固定一个桌面视口，只开关右栏，看输入器能否切换样式；仅改变窗口宽度不足以证明容器响应。

## 验收入口

[任务对话版](CODEX-INTERFACE-MAP.md)记录上一阶段的画面；本轮以[布局浏览器测试](../e2e/workbench-layout.spec.ts)和当前截图为准。原[对话回归](../e2e/workbench-conversation.spec.ts)与[成果回归](../e2e/workbench.spec.ts)仍须通过。

## 同屏实拍

同一个 **1280px** 浏览器视口，同一条任务与草稿：默认关闭右栏时输入框约 **716px**；打开时约 **672px** 并出现「更多」。测量的是实际文本框宽度，而不是用窗口宽度推算。

- [默认对话优先](adaptive-layout-assets/01-对话优先.png) · [打开成果栏](adaptive-layout-assets/02-打开右栏.png) · [展开更多操作](adaptive-layout-assets/03-更多菜单.png)
- [展开检查器](adaptive-layout-assets/04-展开检查器.png) · [820px 平板视口](adaptive-layout-assets/05-平板.png) · [390px 手机视口](adaptive-layout-assets/06-手机.png)

截图使用真实本机 FastAPI、Agno 调度和 SQLite；回复是确定性演示模型。不是实体设备或 Codex 原版截图。

独立回归：16 项工作台浏览器用例全部通过（4 项新布局、12 项既有对话及成果用例）；覆盖固定视口宽度变化、焦点与滚动恢复、未知发送回执及桌面/窄屏成果入口。后端 11 项通过，构建通过。

完整回归：65 项 Chromium 浏览器用例通过，覆盖原聊天、组件库、本地 Agno 及新工作台。浏览器视口测试不等同实体设备验收。
