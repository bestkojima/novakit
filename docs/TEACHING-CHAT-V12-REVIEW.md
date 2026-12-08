# V1.2 视觉改版与双评审 · 2026-12-08

## 模板与改动

主参考 [shadcn 官方 Chatbot Template](https://github.com/shadcn-ui/chatbot-template/blob/main/components/chat.tsx)（MIT）；次参考 [assistant-ui Thread](https://www.assistant-ui.com/elements/thread)。只借布局、阅读宽度和状态组织，不换 Next.js、AI SDK、Vercel Gateway 或现有 AG-UI/OpenUI。首页标题、输入和低调建议聚为一组；已用同宽阅读列。窄侧栏只保留真实的新对话与可展开示例，头部删掉没接线的分享、搜索与账号界面。

## 两道独立评审

- **设计评审**：查看桌面浅/深、320 px 手机、平板横/竖的真实浏览器截图，并与 V1.1 对照。通过；按意见把默认侧栏从 304 px 缩至 248 px，切换快捷键按系统显示。没有将视觉判断写成用户已认可。
- **功能评审**：独立复核 composer 的首次发送、中文合成、停止及后续可输入、输入区快捷键、示例搜索、模拟 SSE 断流、工具状态，以及 OpenUI 平板旋转。未发现阻断 V1.2 演示的回归。方向切换保留对话和答题不等于刷新后持久化。模拟断流后能手动发下一条，不等于自动重试、真实后端或恢复失败请求。
- **负责人复验**：全套 Chromium 27/27（一轮完整测试），补充中文合成与停止后继续输入的独立用例通过，累计 28 个不同用例。AG-UI 22/22 回放过、构建过、lint 无错误（既有 6 条警告）。未在平板真机和真实模型环境联调。

后续每版先按设计评审看实际截图，再独立做功能评审。不要仅用测试通过代替设计审美和可用性，也不因为截图好看跳过正确性与失败恢复。

## 预览与恢复

下载 ZIP 后解压，在 `preview` 目录运行 `python -m http.server 4173 --bind 127.0.0.1`，访问 `http://127.0.0.1:4173/`。从 Git bundle 恢复：`git clone -b teaching-chat-v1.2 teaching-chat-v1.2.bundle novakit`。无需真实账号或模型。未推 GitHub、未公开发布。
