# NovaKit 任务工作台｜任务对话版

参考 [Codex 桌面工作台](https://openai.com/index/introducing-the-codex-app/) 的工作顺序：**项目 → 任务 → 执行 → 审阅**。不复用 Codex 服务，也不把教学卡作为工作台入口。原聊天和组件展台照常独立使用。

## 体验方式

源码构建要求 Node 20.19+（20.x）或 22.12+、Python 3.12；本版用 Node 24.22.3 验收；以下使用 POSIX shell，Windows 可在 WSL 运行，或将激活/环境变量换成 PowerShell 语法。

```bash
npm ci
python -m venv .venv
.venv/bin/python -m pip install -r backend/requirements-dev.txt
mkdir -p "$HOME/.novakit"
NOVAKIT_WORKBENCH_DB="$HOME/.novakit/workbench.sqlite3" \
  .venv/bin/python -m uvicorn backend.workbench:app --host 127.0.0.1 --port 8791
# 另开终端
NOVAKIT_WORKBENCH_PORT=8791 npm run dev -- --host 127.0.0.1
# 打开 http://127.0.0.1:5173/workbench/
```

创建一个项目和任务，例如「NovaKit 迭代 / 工作台复核」。中央默认是「对话」：先输入「我们要备课，一次函数」，随后输入「继续上一轮」；回复会上下文引用此前的任务对话。输入「查看任务成果」可查看真实的本地只读工具事件。

切换「生成成果」后，输入「核对桌面三栏体验；检查平板布局；补充回归测试」并运行。查看阶段与日志，点击产物入口或「打开成果」后查看生成的 Markdown 及变更，记录审阅意见；再提交新版，在变更页对照两个结果。刷新后项目、任务、运行、审阅记录仍从 SQLite 读取。

### 预构建体验包

解压后的目录内已有 `dist/`，不需要 npm；若使用源码仓库，则先执行 `npm run build`。Python 3.12 中执行 `python -m pip install -r backend/requirements.txt`（建议使用独立虚拟环境），再执行 `python scripts/workbench-preview.py`，访问终端打印的本地地址。默认数据库为用户目录下的 `.novakit/workbench.sqlite3`，也可用 `--db` 单独指定。

## 接口

统一前缀 `/workbench-api`，详见本地 FastAPI `/docs`：

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET / POST | `/projects` | 列出或创建项目 |
| GET / POST | `/projects/{projectId}/tasks` | 项目内列出或创建任务 |
| GET | `/tasks/{taskId}` | 任务及历史运行 |
| GET | `/tasks/{taskId}/conversation` | 任务对话（消息、状态、公用工具结果） |
| POST | `/tasks/{taskId}/conversation/turns` | 发起对话；同任务的相同编号、相同内容可安全重放 |
| POST | `/tasks/{taskId}/runs` | 启动本地生成，立即返回排队记录 |
| GET | `/tasks/{taskId}/runs/{runId}` | 查询进度与成果 |
| POST | `/tasks/{taskId}/runs/{runId}/review` | 对已完成的运行给出通过或修改意见 |

## 边界

- 对话走真实的 Agno Agent 调度，回复提供方是本地确定性规则模型，不是联网大模型。最多选入同任务前 6 轮成功对话和 12,000 字符的历史；不会共享其他任务或调用长期记忆。界面轮询取得已提交快照，不逐 token 流式输出。
- 生成成果模式实际执行的是读取需求、生成 Markdown 计划、校验结构并写入 SQLite。变更比较的是同一任务前后两版产物；不是 Git 工作树。执行日志只读，不可输入命令。
- 本地规则运行不调用付费模型，不操作目标仓库。与原聊天的 AG-UI 会话服务分开；没有生产鉴权、远程工作环境、真实 shell、自动提交、长期记忆或完整 Codex 功能对等。
- 单人、单进程、本机回环使用。不要在公网、局域网或反向代理后开放本地演示网关。
- 原版 `/` 为聊天入口，`/components/` 为组件展台。这里只新增工作台，不提前删界面。
