import { useId, useMemo, useState } from "react"
import { Check, Download, FileText, GitCompare, MessageSquare, Terminal } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import type { WorkbenchRun } from "./workbench-api"

type ReviewDecision = "approved" | "changes_requested"

type DiffLine = {
  kind: "same" | "add" | "remove"
  oldNumber: number | null
  newNumber: number | null
  text: string
}

const DIFF_CELL_LIMIT = 160_000
const lineSplit = (text: string) =>
  text === "" ? [] : text.replaceAll("\r\n", "\n").replace(/\n$/, "").split("\n")

/** Bounded line comparison. Retains matching edges even when the middle is too large for LCS. */
// oxlint-disable-next-line react/only-export-components -- Pure comparison is exported for direct verification.
export function buildWorkbenchDiff(previous: string, next: string): DiffLine[] {
  const a = lineSplit(previous)
  const b = lineSplit(next)
  const rows: DiffLine[] = []
  const same = (i: number, j: number) =>
    rows.push({ kind: "same", oldNumber: i + 1, newNumber: j + 1, text: a[i] })
  const remove = (i: number) =>
    rows.push({ kind: "remove", oldNumber: i + 1, newNumber: null, text: a[i] })
  const add = (j: number) =>
    rows.push({ kind: "add", oldNumber: null, newNumber: j + 1, text: b[j] })
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) {
    same(start, start)
    start++
  }
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  let i = start
  let j = start
  const height = endA - start + 1
  const width = endB - start + 1
  if (height > 1 && width > 1 && height * width <= DIFF_CELL_LIMIT) {
    const lcs = new Uint16Array(height * width)
    const index = (x: number, y: number) => (x - start) * width + y - start
    for (let x = endA - 1; x >= start; x--) {
      for (let y = endB - 1; y >= start; y--) {
        lcs[index(x, y)] = a[x] === b[y]
          ? lcs[index(x + 1, y + 1)] + 1
          : Math.max(lcs[index(x + 1, y)], lcs[index(x, y + 1)])
      }
    }
    while (i < endA && j < endB) {
      if (a[i] === b[j]) same(i++, j++)
      else if (lcs[index(i + 1, j)] >= lcs[index(i, j + 1)]) remove(i++)
      else add(j++)
    }
  }
  while (i < endA) remove(i++)
  while (j < endB) add(j++)
  while (i < a.length && j < b.length) same(i++, j++)
  return rows
}

function downloadMarkdown(path: string, markdown: string) {
  const name = (path.split(/[/\\]/).pop() ?? "").replace(/[^\p{L}\p{N}._-]/gu, "_")
  const safeName = !name || /^\.+$/.test(name) ? "结果.md" : name
  const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }))
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = safeName
  anchor.hidden = true
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const statusLabel = {
  queued: "排队中",
  running: "运行中",
  completed: "已完成",
  failed: "运行失败",
} as const

const emptyClass = "rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm leading-6 text-muted-foreground"

type WorkbenchReviewProps = {
  run: WorkbenchRun | null
  onReview: (decision: ReviewDecision, note?: string) => Promise<void>
}

export function WorkbenchReview({ run, onReview }: WorkbenchReviewProps) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <h2 id={headingId} className="text-sm font-semibold">{run ? "所选运行" : "暂无成果"}</h2>
        {run && <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {statusLabel[run.status] ?? run.status}
        </span>}
      </header>
      {!run ? <p className={emptyClass}>运行一个任务后，就能在这里检查文件和变更。</p> :
        <ReviewTabs key={run.id} run={run} onReview={onReview} />}
    </section>
  )
}

function ReviewTabs({ run, onReview }: WorkbenchReviewProps & { run: WorkbenchRun }) {
  const noteId = useId()
  const [note, setNote] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const artifact = run.artifact
  const diff = useMemo(() => artifact ? buildWorkbenchDiff(artifact.before, artifact.after) : [], [artifact])
  const additions = diff.filter(line => line.kind === "add").length
  const deletions = diff.filter(line => line.kind === "remove").length
  const noArtifact = run.status === "failed" ? "本次运行失败，没有可审阅的文件。请查看执行日志。" :
    "等待本次运行产出文件。"
  const reviewLabel = run.review === "approved" ? "已通过" :
    run.review === "changes_requested" ? "已请求修改" : "待审阅"

  async function submitReview(decision: ReviewDecision) {
    if (pending || run.status !== "completed" || !artifact) return
    setPending(true)
    setError("")
    try {
      await onReview(decision, note.trim() || undefined)
      setNote("")
    } catch (problem) {
      setError(problem instanceof Error && problem.message.trim() ?
        problem.message.slice(0, 200) : "没有保存审阅决定，请重试。")
    } finally {
      setPending(false)
    }
  }

  return (
    <Tabs defaultValue="preview" className="min-w-0 gap-3">
      <TabsList aria-label="成果视图">
        <TabsTrigger value="preview" className="gap-1 px-1 text-xs"><FileText aria-hidden="true" />预览</TabsTrigger>
        <TabsTrigger value="diff" className="gap-1 px-1 text-xs"><GitCompare aria-hidden="true" />变更</TabsTrigger>
        <TabsTrigger value="review" className="gap-1 px-1 text-xs"><MessageSquare aria-hidden="true" />审阅</TabsTrigger>
      </TabsList>
      <TabsContent value="preview" className="min-w-0">
        {artifact ? (
          <div className="min-w-0 overflow-hidden rounded-lg border border-border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2">
              <span className="min-w-0 break-all font-mono text-xs">{artifact.path}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => downloadMarkdown(artifact.path, artifact.after)}>
                <Download aria-hidden="true" />下载 Markdown
              </Button>
            </div>
            <pre data-testid="workbench-file-content" tabIndex={0} aria-label="Markdown 文件内容"
              className="max-h-[30rem] overflow-y-auto whitespace-pre-wrap break-words p-3 font-mono text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring">{artifact.after}</pre>
          </div>
        ) : <p className={emptyClass}>{noArtifact}</p>}
      </TabsContent>
      <TabsContent value="diff" className="min-w-0">
        {!artifact ? <p className={emptyClass}>{noArtifact}</p> :
          <div className="min-w-0 overflow-hidden rounded-lg border border-border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2">
              <span className="min-w-0 break-all font-mono text-xs">{artifact.path}</span>
              <p className="flex gap-2 text-xs">
                <span className="text-emerald-700 dark:text-emerald-300">新增 {additions} 行</span>
                <span className="text-red-700 dark:text-red-300">删除 {deletions} 行</span>
              </p>
            </div>
            {additions + deletions === 0 && <p className="p-3 text-sm text-muted-foreground">
              {artifact.before === artifact.after ? "没有内容变更。" : "只有换行格式变化。"}
            </p>}
            {additions + deletions > 0 && (
              <div className="max-h-[30rem] overflow-y-auto font-mono text-xs leading-5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                role="region" aria-label="逐行变更" tabIndex={0}>
                {diff.map((line, index) => (
                  <div key={index} data-testid={`workbench-diff-${line.kind}`}
                    className={`grid min-w-0 grid-cols-[2.2rem_2.2rem_0.9rem_minmax(0,1fr)] ${line.kind === "add"
                      ? "bg-emerald-500/10 text-emerald-900 dark:text-emerald-200" : line.kind === "remove"
                        ? "bg-red-500/10 text-red-900 dark:text-red-200" : ""}`}>
                    <span aria-label={line.oldNumber === null ? undefined : `原第 ${line.oldNumber} 行`}
                      className="select-none border-r border-border/50 pr-1 text-right text-muted-foreground">{line.oldNumber}</span>
                    <span aria-label={line.newNumber === null ? undefined : `新第 ${line.newNumber} 行`}
                      className="select-none border-r border-border/50 pr-1 text-right text-muted-foreground">{line.newNumber}</span>
                    <span className="select-none text-center">{line.kind === "add" ? "+" : line.kind === "remove" ? "−" : ""}</span>
                    <code className="whitespace-pre-wrap break-words pr-2 [overflow-wrap:anywhere]">{line.text || " "}</code>
                  </div>
                ))}
              </div>
            )}
          </div>}
      </TabsContent>
      <TabsContent value="review" className="min-w-0">
        {run.status !== "completed" || !artifact ? <p className={emptyClass}>{noArtifact}</p> :
          <div aria-busy={pending} className="space-y-3 rounded-lg border border-border p-3">
            <p role="status" className="text-sm font-medium">{reviewLabel}</p>
            {run.reviewNote && <p className="whitespace-pre-wrap break-words rounded-md bg-muted/50 p-2 text-xs text-muted-foreground">{run.reviewNote}</p>}
            <label htmlFor={noteId} className="block text-xs font-medium">审阅意见</label>
            <Textarea id={noteId} value={note} maxLength={1000} disabled={pending}
              placeholder="可选：记录你的判断，或说明需要改哪里"
              onChange={event => setNote(event.target.value)} />
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={pending} onClick={() => void submitReview("approved")}>
                <Check aria-hidden="true" />通过审阅
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => void submitReview("changes_requested")}>
                请求修改
              </Button>
            </div>
            {pending && <p role="status" className="text-xs text-muted-foreground">正在保存审阅…</p>}
            {error && <p role="alert" className="break-words text-xs text-destructive">{error}</p>}
          </div>}
      </TabsContent>
    </Tabs>
  )
}

export function WorkbenchRunLog({ run }: { run: WorkbenchRun | null }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="min-w-0 overflow-hidden rounded-lg border border-border bg-muted/30">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border px-3 py-2">
        <Terminal aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <h2 id={headingId} className="text-xs font-semibold">执行日志</h2>
        <span className="text-xs text-muted-foreground">只读</span>
      </header>
      <div role="log" aria-labelledby={headingId} aria-relevant="additions" tabIndex={0}
        className="max-h-52 overflow-y-auto p-3 font-mono text-xs leading-5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring">
        {run?.logs.length ? run.logs.map((line, index) => (
          <div key={index} className="flex min-w-0 gap-2">
            <span aria-hidden="true" className="w-5 shrink-0 select-none text-right text-muted-foreground">{index + 1}</span>
            <code className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{line}</code>
          </div>
        )) : <p className="text-muted-foreground">{run?.status === "failed" ? "运行失败，服务端没有返回日志。" : "暂无执行日志。"}</p>}
      </div>
    </section>
  )
}
