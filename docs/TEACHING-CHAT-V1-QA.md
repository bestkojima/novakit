# V1 验收记录 · 2026-12-08（北京时间）

| 检查 | 实际结果 |
| --- | --- |
| TypeScript 和 Vite 生产构建 | 通过；Vite 提示主 JS chunk 约 1.94 MB（gzip 约 607 KB），下一轮做按需加载 |
| Oxlint | 无错误，有 6 条既有 fast-refresh 导出警告 |
| AG-UI 全场景回放 | 22/22；236 个事件 |
| Surface 互转 | A2UI / 既有 OpenUI 子集 / AG-UI 桥全过；新一次函数卡另用官方 OpenUI Renderer |
| Playwright Chromium | 23/23；一次函数模拟及录像回放、390 px、键盘、判题和编辑清反馈；普通聊天、断流后重试、原有面板和 Surface |
| 端到端校验范围 | 本地模拟和受控 SSE；没有接真实账号/模型，没有 Android 原生实机测试 |

独立评审复核工具结果、新会话 ID、OpenUI 参数防线、向量判题和 CRLF/UTF-8 分片。交付前修复提前 EOF 假成功、SSE 分片、会话串联、跨域链接覆盖、向量编辑保留旧绿灯等问题。系统 Chromium 只有启动脚本，默认 Playwright 下载源未获访问；最终用独立 npm 发行版本的 Chromium 完成全部浏览器用例。未安装到用户电脑。无公开推送。
