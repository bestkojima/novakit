import { useId, useState } from "react"
import { ArrowUp, CircleAlert, LoaderCircle } from "lucide-react"
import { AiPromptInput, AiTextMessage, AiToolActivity } from "@/components/ai/workbench-elements"
import { Button } from "@/components/ui/button"
import { InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"

const MESSAGE_EXAMPLES = {
  normal: "我会把你的目标拆成可核对的步骤。先确认第一项交付，再从现有任务继续。",
  long: "目标：补一份可以在桌面和平板独立执行的验收清单。\n\n1. 对照原任务，列出同任务的近期上下文和新要求。\n2. 明确输入、操作步骤、预期产物、异常恢复与不支持的状态。\n\n长标识符示例：NovaKit_workbench_component_catalog_with_a_deliberately_long_unbroken_identifier_for_mobile_wrap_verification。",
  pending: "",
  recovery: "",
} as const
const TOOL_EXAMPLES = {
  none: [],
  completed: [{ id: "gallery-tool-ok", label: "查看任务成果", status: "completed", summary: "离线示例：已有成果 artifacts/执行方案.md。" }],
  failed: [{ id: "gallery-tool-error", label: "查看任务成果", status: "failed", summary: "离线示例：暂时无法读取当前任务成果。" }],
} as const

export function WorkbenchElementsGallery() {
  const inputId = useId()
  const [message, setMessage] = useState<keyof typeof MESSAGE_EXAMPLES>("normal")
  const [tool, setTool] = useState<keyof typeof TOOL_EXAMPLES>("completed")
  const [compact, setCompact] = useState(false)
  const [draft, setDraft] = useState("")
  const [echo, setEcho] = useState("")
  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-muted/30 p-3 text-sm">
        <label className="grid gap-1">
          <span className="font-medium">消息示例</span>
          <select className="min-h-9 rounded-lg border bg-background px-2" value={message}
            onChange={event => setMessage(event.target.value as keyof typeof MESSAGE_EXAMPLES)}>
            <option value="normal">普通消息</option><option value="long">长文本</option>
            <option value="pending">等待回复</option><option value="recovery">发送未确认</option>
          </select>
        </label>
        <label className="grid gap-1">
          <span className="font-medium">工具示例</span>
          <select className="min-h-9 rounded-lg border bg-background px-2" value={tool}
            onChange={event => setTool(event.target.value as keyof typeof TOOL_EXAMPLES)}>
            <option value="none">无工具</option><option value="completed">已完成</option><option value="failed">失败</option>
          </select>
        </label>
        <div className="grid gap-1">
          <span className="font-medium">输入区尺寸</span>
          <div role="group" aria-label="示例输入宽度" className="flex items-center gap-1">
            <Button type="button" size="sm" variant={compact ? "outline" : "secondary"} aria-pressed={!compact} onClick={() => setCompact(false)}>宽版</Button>
            <Button type="button" size="sm" variant={compact ? "secondary" : "outline"} aria-pressed={compact} onClick={() => setCompact(true)}>窄版</Button>
          </div>
        </div>
        <span className="ml-auto rounded-full border bg-background px-2 py-1 text-xs text-muted-foreground">离线示例</span>
      </div>

      <div className="mx-auto min-w-0 space-y-5 rounded-xl border bg-background p-3 sm:p-4" style={{ width: "100%", maxWidth: compact ? 340 : undefined }}>
        <div className="grid min-w-0 gap-4">
          <AiTextMessage role="user" text="先整理平板版验收步骤，并检查已生成的成果。" />
          <AiTextMessage
            role="assistant" author="Nova" avatar="N" text={MESSAGE_EXAMPLES[message]}
            activity={<AiToolActivity key={tool} items={TOOL_EXAMPLES[tool]} />}
          >
            {message === "pending" && <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <LoaderCircle size={14} aria-hidden />等待回复（示例状态）
            </p>}
            {message === "recovery" && <p role="status" className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <CircleAlert size={14} aria-hidden className="shrink-0" />发送未确认时，工作台以原消息 ID 查询或重试；此展台不发送请求。
            </p>}
          </AiTextMessage>
        </div>

        <form onSubmit={event => {
          event.preventDefault()
          if (!draft.trim()) return
          setEcho(draft.trim())
          setDraft("")
        }}>
          <label htmlFor={inputId} className="sr-only">AI Elements 示例消息</label>
          <AiPromptInput actions={<>
            <span className="min-w-0 break-words text-xs text-muted-foreground">离线 · Shift + Enter 换行</span>
            <InputGroupButton className="ml-auto shrink-0" type="submit" variant="secondary" size="sm" disabled={!draft.trim()}>
              <ArrowUp size={14} aria-hidden />本地回显
            </InputGroupButton>
          </>}>
            <InputGroupTextarea id={inputId} value={draft} maxLength={2000} placeholder="试打几个字，只在此处回显"
              onChange={event => setDraft(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
                  event.preventDefault()
                  event.currentTarget.form?.requestSubmit()
                }
              }} />
          </AiPromptInput>
        </form>
        {echo && <p className="whitespace-pre-wrap break-words text-sm [overflow-wrap:anywhere]" role="status">AI Elements 本地回显：{echo}</p>}
      </div>
    </div>
  )
}
