import { useState, type ReactNode } from "react"

import { WorkbenchElementsGallery } from "@/components/workbench-elements-gallery"
import { Composer } from "@/components/chat/composer"
import { MessageBubble } from "@/components/chat/message-bubble"
import { OpenuiLesson } from "@/components/generative/openui-lesson"
import { Button } from "@/components/ui/button"
import { TooltipProvider } from "@/components/ui/tooltip"
import { LINEAR_SOURCE, MATH_STANDARD } from "@/lib/lesson-catalog"
import { DEFAULT_MODEL_ID, DEFAULT_REASONING_EFFORT } from "@/lib/models"
import type { ChatMessage } from "@/components/chat/types"

const TOOL_STATES = { running: "运行中", done: "完成", error: "错误", interrupted: "已中断" } as const
const LESSONS = { valid: LINEAR_SOURCE, invalid: 'root = LinearExplorer("无效的目标位置", 3, 3)' } as const
const selectStyle = "rounded-md border bg-background px-2 py-1.5"

function Example({ id, title, summary, code, children }: {
  id: string; title: string; summary: string; code: string; children: ReactNode
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="min-w-0 scroll-mt-6 rounded-2xl border bg-card p-4 sm:p-6">
      <h2 id={`${id}-title`} className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{summary}</p>
      <div className="mt-4 min-w-0 rounded-xl border bg-background p-3 sm:p-4">{children}</div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-muted-foreground">查看调用示例</summary>
        <pre className="mt-2 overflow-x-auto rounded-lg bg-muted p-3"><code>{code}</code></pre>
      </details>
    </section>
  )
}

export function ComponentGallery() {
  const [dark, setDark] = useState(false)
  const [draft, setDraft] = useState("")
  const [baseNotice, setBaseNotice] = useState("")
  const [echo, setEcho] = useState("")
  const [busy, setBusy] = useState(false)
  const [model, setModel] = useState(DEFAULT_MODEL_ID)
  const [effort, setEffort] = useState(DEFAULT_REASONING_EFFORT)
  const [tool, setTool] = useState<keyof typeof TOOL_STATES>("done")
  const [lesson, setLesson] = useState<keyof typeof LESSONS>("valid")
  const message: ChatMessage = {
    id: "gallery-assistant", role: "assistant", time: "示例",
    content: "先固定截距，再改变斜率，观察直线如何绕截点转动。",
    parts: [
      { type: "tool", id: "gallery-tool", name: "生成练习预览", input: "一次函数（本地示例）", state: tool,
        output: tool === "done" ? "已生成离线练习。" : tool === "error" ? "示例：无法读取练习。" : undefined },
      { type: "sources", items: [{ title: "义务教育数学课程标准（2022 年版）", url: MATH_STANDARD }] },
    ],
  }

  return (
    <div className={dark ? "dark" : undefined}>
      <TooltipProvider>
        <main className="min-h-dvh bg-background text-foreground">
          <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-8 sm:px-6 sm:py-12">
            <header className="space-y-4 pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <a href="/" className="text-sm text-muted-foreground underline underline-offset-4">返回聊天</a>
                <Button variant="outline" size="sm" aria-pressed={dark} onClick={() => setDark(value => !value)}>深色模式</Button>
              </div>
              <h1 className="text-3xl font-semibold tracking-tight">NovaKit 组件展示</h1>
              <p className="text-sm text-muted-foreground">复用实际聊天组件。全是本地示例，不请求模型，不读写会话或记忆。</p>
              <nav aria-label="组件目录" className="flex flex-wrap gap-4 text-sm [&_a]:underline">
                <a href="#base">基础组件</a><a href="#chat">聊天组件</a><a href="#ai-elements">AI Elements</a><a href="#lesson">OpenUI 教学卡</a>
              </nav>
            </header>

            <Example id="base" title="基础组件" summary="主按钮、次按钮和禁用状态。"
              code={'<Button variant="outline" disabled>暂不可用</Button>'}>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setBaseNotice("已试用主按钮")}>试用主按钮</Button>
                <Button variant="outline" onClick={() => setBaseNotice("")}>清除提示</Button>
                <Button disabled variant="outline">暂不可用</Button>
              </div>
              <p role="status" className="mt-2 text-sm text-muted-foreground">{baseNotice}</p>
            </Example>

            <Example id="chat" title="聊天组件" summary="发送只产生本地回显；工具状态用下拉框切换。"
              code={"<Composer ... />\n<MessageBubble message={message} />"}>
              <Composer isEmpty value={draft} onChange={setDraft} isStreaming={busy}
                onSend={() => { if (draft.trim() && !busy) { setEcho(draft.trim()); setDraft(""); setBusy(true) } }}
                onStop={() => setBusy(false)} stopLabel="结束本地演示"
                model={model} onModelChange={setModel} reasoningEffort={effort} onReasoningEffortChange={setEffort} focusSignal={0} />
              <p role="status" className="mt-2 break-words text-sm">{echo && `本地回显：${echo}`}</p>
              <div className="my-4 flex flex-wrap items-center gap-2 text-sm">
                <label>工具状态 <select value={tool} onChange={event => setTool(event.target.value as keyof typeof TOOL_STATES)} className={selectStyle}>
                  {Object.entries(TOOL_STATES).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
                </select></label>
                <Button size="sm" variant="ghost" onClick={() => {setDraft(""); setEcho(""); setBusy(false); setTool("done"); setModel(DEFAULT_MODEL_ID); setEffort(DEFAULT_REASONING_EFFORT)}}>重置聊天示例</Button>
              </div>
              <MessageBubble message={message} />
            </Example>

            <Example id="ai-elements" title="AI Elements 工作台组件"
              summary="与任务工作台共用消息、工具活动及输入骨架。可切换长消息、工具失败、发送恢复和窄版示例；不会请求后端。"
              code={"<AiTextMessage role=\"assistant\" text={text} activity={<AiToolActivity items={tools} />} />\n<AiPromptInput actions={actions}>{input}</AiPromptInput>"}>
              <WorkbenchElementsGallery />
            </Example>

            <Example id="lesson" title="OpenUI 教学卡" summary="用真实 OpenUI 渲染器试做一次函数，或检查参数越界时的降级。"
              code={"<OpenuiLesson source={LINEAR_SOURCE} />"}>
              <label className="text-sm">题卡状态 <select value={lesson} onChange={event => setLesson(event.target.value as keyof typeof LESSONS)} className={selectStyle}>
                <option value="valid">正常</option><option value="invalid">参数超界</option>
              </select></label>
              <OpenuiLesson source={LESSONS[lesson]} />
            </Example>
          </div>
        </main>
      </TooltipProvider>
    </div>
  )
}
