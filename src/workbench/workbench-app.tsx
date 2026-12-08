import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import type { FormEvent, ReactNode } from "react"
import {
  ArrowUp, Check, ChevronDown, ChevronRight, Circle, CircleAlert, Clock3, Folder,
  FolderPlus, GitCompareArrows, LayoutList, ListTodo, LoaderCircle, Maximize2, MessageSquare, Minimize2, PanelLeft, PanelRight,
  Plus, SquareTerminal, X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { isRunActive, workbenchApi } from "./workbench-api"
import type { ReviewDecision, WorkbenchProject, WorkbenchRun, WorkbenchTask, WorkbenchThread } from "./workbench-api"
import { WorkbenchReview, WorkbenchRunLog } from "./workbench-review"
import { WorkbenchConversation } from "./workbench-conversation"
import "./workbench.css"

type Pane = "projects" | "thread" | "review" | "logs"
type Inspector = "closed" | "side" | "expanded"
type FocusRequest = "close" | "origin" | "geometry" | "mobile-task" | "artifact-input"
const DESKTOP_VIEW = "(min-width: 901px)"
function subscribeDesktopView(notify: () => void) {
  const dimensions = window.matchMedia(DESKTOP_VIEW)
  dimensions.addEventListener("change", notify)
  return () => dimensions.removeEventListener("change", notify)
}
const getDesktopView = () => window.matchMedia(DESKTOP_VIEW).matches
const getServerView = () => true
type InlineForm = "project" | "task" | null
const SELECTED_PROJECT = "novakit.workspace.project"
const taskKey = (projectId: string) => `novakit.workspace.task.${projectId}`
const statusText: Record<WorkbenchTask["status"], string> = {
  idle: "待运行", queued: "排队中", running: "运行中", completed: "已完成", failed: "失败",
}

function readSelection(key: string) {
  try { return localStorage.getItem(key) ?? "" } catch { return "" }
}
function saveSelection(key: string, value: string) {
  try { if (value) localStorage.setItem(key, value) } catch { /* Private browsing */ }
}
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "操作失败，请稍后重试。"
}

function Status({ status, compact = false }: { status: WorkbenchTask["status"]; compact?: boolean }) {
  const Icon = status === "running" ? LoaderCircle : status === "queued" ? Clock3 :
    status === "completed" ? Check : status === "failed" ? CircleAlert : Circle
  return (
    <span className={`wb-status wb-status--${status}`} title={statusText[status]}>
      <Icon aria-hidden size={compact ? 13 : 15} />
      {compact ? <span className="wb-sr-only">{statusText[status]}</span> : statusText[status]}
    </span>
  )
}
function SectionButton({ children, onClick, label, disabled }: { children: ReactNode; onClick: () => void; label: string; disabled?: boolean }) {
  return <Button variant="ghost" size="icon-sm" type="button" onClick={onClick} aria-label={label} title={label} disabled={disabled} className="wb-icon-button">{children}</Button>
}
function EntryField({
  kind, pending, submit, cancel,
}: {
  kind: "project" | "task"
  pending: boolean
  submit: (value: string) => void
  cancel: () => void
}) {
  const [value, setValue] = useState("")
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { input.current?.focus() }, [])
  const isProject = kind === "project"
  const label = isProject ? "项目名称" : "任务标题"
  const button = isProject ? "创建项目" : "创建任务"
  return (
    <form className="wb-create" onSubmit={(event) => { event.preventDefault(); if (!pending && value.trim()) submit(value.trim()) }}>
      <label htmlFor={`wb-${kind}-title`}>{label}</label>
      <input ref={input} id={`wb-${kind}-title`} value={value} maxLength={80} onChange={(event) => setValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") cancel() }} />
      <div>
        <Button type="button" size="xs" variant="ghost" onClick={cancel} disabled={pending}>取消</Button>
        <Button type="submit" size="xs" disabled={!value.trim() || pending}>{button}</Button>
      </div>
    </form>
  )
}

function RunCard({ run, index, selected, select }: { run: WorkbenchRun; index: number; selected: boolean; select: (trigger: HTMLButtonElement) => void }) {
  return (
    <article className="wb-run" data-testid="workbench-run-card">
      <div className="wb-prompt-bubble"><span>你</span><div>{run.prompt}</div></div>
      <div className={`wb-run-panel${selected ? " wb-run-panel--selected" : ""}`}>
        <div className="wb-run-head">
          <h3><ListTodo size={16} aria-hidden />第 {index + 1} 次运行</h3>
          <Status status={run.status} />
        </div>
        {run.steps.length > 0 ? (
          <ol className="wb-steps" aria-label="执行步骤">
            {run.steps.map((step, i) => {
              const done = ["done", "completed", "succeeded", "success"].includes(step.status)
              const current = ["running", "in_progress", "active"].includes(step.status)
              const error = ["failed", "error"].includes(step.status)
              const StepIcon = done ? Check : error ? CircleAlert : current ? LoaderCircle : Circle
              return <li key={`${step.label}-${i}`} data-step-state={done ? "done" : current ? "running" : error ? "failed" : "pending"}><StepIcon size={15} aria-hidden /><span><strong>{step.label}</strong>{step.detail && <small>{step.detail}</small>}</span></li>
            })}
          </ol>
        ) : <p className="wb-run-wait">{run.status === "failed" ? "本次运行未生成可查看的步骤。" : "还没有执行步骤。"}</p>}
        {run.artifact && (
          <button className="wb-artifact-link" type="button" onClick={(event) => select(event.currentTarget)}>
            <GitCompareArrows size={16} aria-hidden />
            <span>{run.artifact.path}</span><ChevronRight size={15} aria-hidden />
          </button>
        )}
      </div>
    </article>
  )
}

export function WorkbenchApp() {
  const desktop = useSyncExternalStore(subscribeDesktopView, getDesktopView, getServerView)
  const [pane, setPane] = useState<Pane>("thread")
  const [inspector, setInspector] = useState<Inspector>("closed")
  const inspectorVisible = desktop ? inspector !== "closed" : pane === "review"
  const expanded = desktop && inspector === "expanded"
  const mainSurface = useRef<HTMLElement>(null)
  const openResultButton = useRef<HTMLButtonElement>(null)
  const closeResultButton = useRef<HTMLButtonElement>(null)
  const geometryButton = useRef<HTMLButtonElement>(null)
  const mobileTaskButton = useRef<HTMLButtonElement>(null)
  const artifactPrompt = useRef<HTMLTextAreaElement>(null)
  const inspectorOrigin = useRef<HTMLButtonElement>(null)
  const focusRequest = useRef<FocusRequest | null>(null)
  const scrollRestoration = useRef<Array<{ viewport: HTMLElement; top: number }>>([])
  const [centralMode, setCentralMode] = useState<"conversation" | "artifact">("conversation")
  const [chatDrafts, setChatDrafts] = useState<Record<string, string>>({})
  const [projects, setProjects] = useState<WorkbenchProject[] | null>(null)
  const [tasksByProject, setTasksByProject] = useState<Record<string, WorkbenchTask[]>>({})
  const [threads, setThreads] = useState<Record<string, WorkbenchThread>>({})
  const [projectId, setProjectId] = useState("")
  const [taskId, setTaskId] = useState("")
  const [runSelection, setRunSelection] = useState<Record<string, string>>({})
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [creator, setCreator] = useState<InlineForm>(null)
  const [pending, setPending] = useState<InlineForm>(null)
  const [starting, setStarting] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState("")
  const [logsOpen, setLogsOpen] = useState(false)
  const [draftReadError, setDraftReadError] = useState("")
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const projectLoadSelection = useRef("")
  const taskLoadSelection = useRef("")
  const startingRef = useRef<string | null>(null)
  const mutationVersion = useRef(0)
  const currentTask = useRef("")
  const setTaskChatDraft = useCallback((value: string) => setChatDrafts((prev) => ({ ...prev, [taskId]: value })), [taskId])
  const draft = taskId ? drafts[taskId] ?? "" : ""
  const project = projects?.find((item) => item.id === projectId)
  const tasks = tasksByProject[projectId]
  const activeInProject = tasks?.some((item) => isRunActive(item.status)) ?? false
  const thread = threads[taskId]
  const activeRun = thread?.runs.find((item) => isRunActive(item.status))
  const selectedRun = thread?.runs.find((item) => item.id === runSelection[taskId]) ?? thread?.runs.at(-1) ?? null
  const displayedStatus = thread?.status ?? tasks?.find((item) => item.id === taskId)?.status
  const locked = !thread || Boolean(activeRun) || starting === taskId

  const selectTask = (id: string) => {
    if (currentTask.current !== id) setCentralMode("conversation")
    currentTask.current = id
    taskLoadSelection.current = id
    saveSelection(taskKey(projectLoadSelection.current), id)
    setTaskId(id)
    setDraftReadError("")
  }
  const selectProject = (id: string) => {
    projectLoadSelection.current = id
    saveSelection(SELECTED_PROJECT, id)
    setProjectId(id)
    selectTask("")
  }

  useEffect(() => {
    const ctrl = new AbortController()
    workbenchApi.projects(ctrl.signal).then(({ projects: result }) => {
      if (ctrl.signal.aborted) return
      setProjects(result)
      const desired = projectLoadSelection.current || readSelection(SELECTED_PROJECT)
      const next = result.find((item) => item.id === desired)?.id ?? result[0]?.id ?? ""
      if (next !== projectLoadSelection.current) selectProject(next)
      setError("")
    }).catch((cause) => { if (!ctrl.signal.aborted) setError(errorMessage(cause)) })
    return () => ctrl.abort()
  }, [revision])

  useEffect(() => {
    if (!projectId) return
    const ctrl = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const loadTasks = async (retry = 0) => {
      const version = mutationVersion.current
      try {
        const { tasks: result } = await workbenchApi.tasks(projectId, ctrl.signal)
        if (ctrl.signal.aborted || projectLoadSelection.current !== projectId) return
        if (version !== mutationVersion.current || startingRef.current) {
          timer = setTimeout(() => void loadTasks(), 400)
          return
        }
        setTasksByProject((prev) => ({ ...prev, [projectId]: result }))
        const desired = taskLoadSelection.current || readSelection(taskKey(projectId))
        const next = result.find((item) => item.id === desired)?.id ?? result[0]?.id ?? ""
        if (next !== taskLoadSelection.current) selectTask(next)
        if (result.some((item) => isRunActive(item.status))) timer = setTimeout(() => void loadTasks(), 650)
      } catch (cause) {
        if (ctrl.signal.aborted || projectLoadSelection.current !== projectId) return
        setError(errorMessage(cause))
        if (activeInProject && retry < 3) timer = setTimeout(() => void loadTasks(retry + 1), 1200)
      }
    }
    void loadTasks()
    return () => { ctrl.abort(); clearTimeout(timer) }
  }, [projectId, revision, activeInProject])

  const taskIsActive = Boolean(activeRun)
  useEffect(() => {
    if (!taskId) return
    const ctrl = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const fetchThread = async (retry = 0) => {
      try {
        const result = await workbenchApi.task(taskId, ctrl.signal)
        if (ctrl.signal.aborted || currentTask.current !== taskId) return
        setThreads((prev) => ({ ...prev, [taskId]: result }))
        setTasksByProject((prev) => ({
          ...prev, [result.projectId]: (prev[result.projectId] ?? []).map((item) => item.id === taskId ? { ...item, status: result.status } : item),
        }))
        setDraftReadError("")
        if (result.runs.some((run) => isRunActive(run.status))) timer = setTimeout(() => void fetchThread(), 450)
      } catch (cause) {
        if (ctrl.signal.aborted || currentTask.current !== taskId) return
        setDraftReadError(errorMessage(cause))
        if (taskIsActive && retry < 3) timer = setTimeout(() => void fetchThread(retry + 1), 1200)
      }
    }
    void fetchThread()
    return () => { ctrl.abort(); clearTimeout(timer) }
  }, [taskId, taskIsActive, revision])

  const openCreator = (kind: Exclude<InlineForm, null>) => {
    setError("")
    setCreator(kind)
    setSidebarCollapsed(false)
    setPane("projects")
  }

  async function create(value: string) {
    const kind = creator
    if (!kind || pending) return
    mutationVersion.current += 1
    setPending(kind)
    setError("")
    try {
      if (kind === "project") {
        const item = await workbenchApi.createProject(value)
        setProjects((prev) => [...(prev ?? []), item])
        selectProject(item.id)
      } else {
        const item = await workbenchApi.createTask(projectId, value)
        setTasksByProject((prev) => ({ ...prev, [projectId]: [...(prev[projectId] ?? []), item] }))
        if (projectLoadSelection.current === projectId) { selectTask(item.id); setPane("thread") }
      }
      setCreator(null)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      mutationVersion.current += 1
      setPending(null)
    }
  }

  async function start(event: FormEvent) {
    event.preventDefault()
    const prompt = draft.trim()
    if (!taskId || !prompt || locked || startingRef.current) return
    mutationVersion.current += 1
    startingRef.current = taskId
    setStarting(taskId)
    setDraftReadError("")
    try {
      const incoming = await workbenchApi.start(taskId, prompt)
      setThreads((prev) => {
        const old = prev[taskId]
        if (!old) return prev
        return { ...prev, [taskId]: { ...old, status: incoming.status, runs: [...old.runs.filter((run) => run.id !== incoming.id), incoming] } }
      })
      setTasksByProject((prev) => ({
        ...prev, [projectId]: (prev[projectId] ?? []).map((item) => item.id === taskId ? { ...item, status: incoming.status } : item),
      }))
      setRunSelection((prev) => ({ ...prev, [taskId]: incoming.id }))
      setDrafts((prev) => prev[taskId]?.trim() === prompt ? { ...prev, [taskId]: "" } : prev)
    } catch (cause) {
      if (currentTask.current === taskId) setDraftReadError(errorMessage(cause))
    } finally {
      mutationVersion.current += 1
      startingRef.current = null
      setStarting(null)
    }
  }
  async function review(decision: ReviewDecision, note?: string) {
    if (!selectedRun) return
    const incoming = await workbenchApi.review(taskId, selectedRun.id, decision, note)
    setThreads((prev) => {
      const old = prev[taskId]
      return old ? { ...prev, [taskId]: { ...old, runs: old.runs.map((item) => item.id === incoming.id ? incoming : item) } } : prev
    })
  }

  function captureCentralScroll() {
    // Keep the same DOM and its scroll across width changes. Hiding the expanded
    // backdrop cannot remount the conversation, artifacts, or their drafts.
    scrollRestoration.current = Array.from(mainSurface.current?.querySelectorAll<HTMLElement>(".wb-thread-scroll") ?? [])
      .filter((viewport) => viewport.clientHeight > 0)
      .map((viewport) => ({ viewport, top: viewport.scrollTop }))
  }

  useLayoutEffect(() => {
    for (const { viewport, top } of scrollRestoration.current) {
      if (viewport.isConnected && viewport.clientHeight > 0) viewport.scrollTop = top
    }
    scrollRestoration.current = []
    const request = focusRequest.current
    focusRequest.current = null
    const fallback = desktop ? openResultButton.current : mobileTaskButton.current
    if (request === "origin") {
      const origin = inspectorOrigin.current
      inspectorOrigin.current = null
      const target = origin?.isConnected && origin.getClientRects().length ? origin : fallback
      target?.focus({ preventScroll: true })
    } else if (request === "close") closeResultButton.current?.focus({ preventScroll: true })
    else if (request === "geometry") geometryButton.current?.focus({ preventScroll: true })
    else if (request === "mobile-task") mobileTaskButton.current?.focus({ preventScroll: true })
    else if (request === "artifact-input") artifactPrompt.current?.focus({ preventScroll: true })
  }, [centralMode, desktop, inspector, pane])

  function openInspector(trigger: HTMLButtonElement) {
    if (inspectorVisible) {
      if (desktop) inspectorOrigin.current = trigger
      closeResultButton.current?.focus({ preventScroll: true })
      return
    }
    inspectorOrigin.current = trigger
    focusRequest.current = "close"
    captureCentralScroll()
    if (desktop) setInspector("side")
    else setPane("review")
  }

  function closeInspector() {
    focusRequest.current = desktop ? "origin" : "mobile-task"
    captureCentralScroll()
    if (desktop) setInspector("closed")
    else setPane("thread")
  }

  function changeInspectorGeometry() {
    focusRequest.current = "geometry"
    captureCentralScroll()
    setInspector((previous) => previous === "expanded" ? "side" : "expanded")
  }

  function selectRun(id: string, trigger: HTMLButtonElement) {
    setRunSelection((prev) => ({ ...prev, [taskId]: id }))
    openInspector(trigger)
  }
  return (
    <div className={`novakit-workbench wb-pane--${pane}${sidebarCollapsed ? " wb-sidebar--collapsed" : ""}`} data-inspector-state={desktop ? inspector : inspectorVisible ? "side" : "closed"}>
      <header className="wb-top">
        <div className="wb-brand"><div className="wb-brand-mark">N</div><div><strong>NovaKit</strong> <span>工作台</span></div></div>
        <nav aria-label="NovaKit 应用" className="wb-top-nav">
          <a href="/">聊天</a><a href="/components/">组件库</a><a href="/workbench/" aria-current="page">工作台</a>
        </nav>
        <div className="wb-mode"><span />本地演示</div>
      </header>
      <nav className="wb-mobile-nav" aria-label="工作台面板">
        {([
          ["projects", "项目", Folder], ["thread", "任务", LayoutList], ["review", "成果", GitCompareArrows], ["logs", "日志", SquareTerminal],
        ] as const).map(([key, label, Icon]) => (
          <button key={key} ref={key === "thread" ? mobileTaskButton : undefined} type="button" aria-pressed={pane === key} onClick={(event) => {
            if (key === "review") { openInspector(event.currentTarget); return }
            setPane(key)
            if (key === "projects") setSidebarCollapsed(false)
          }}><Icon size={17} aria-hidden />{label}</button>
        ))}
      </nav>
      <div className="wb-grid">
        <aside className="wb-sidebar" aria-label="项目与任务导航">
          <div className="wb-sidebar-head">
            <h2>项目</h2>
            <div>
              <SectionButton label="新建项目" onClick={() => openCreator("project")} disabled={projects === null}><FolderPlus size={16} /></SectionButton>
            </div>
          </div>
          {creator === "project" && <EntryField kind="project" key="project" submit={create} cancel={() => setCreator(null)} pending={pending === "project"} />}
          {error && <div className="wb-error" role="alert">{error}<button type="button" onClick={() => { setError(""); setRevision((n) => n + 1) }}>刷新列表</button></div>}
          <div className="wb-project-list" data-testid="workbench-project-list">
            {projects === null && !error && <p className="wb-empty-small">正在读取项目…</p>}
            {projects?.length === 0 && <p className="wb-empty-small">还没有项目</p>}
            {projects?.map((item) => (
              <button key={item.id} type="button" className="wb-row" aria-current={item.id === projectId ? "true" : undefined} disabled={pending !== null} onClick={() => { if (item.id !== projectId) selectProject(item.id); setCreator(null) }}>
                <Folder size={16} aria-hidden /><span>{item.name}</span>{item.id === projectId && <ChevronDown size={13} aria-hidden />}
              </button>
            ))}
          </div>
          {project && (
            <>
              <div className="wb-sidebar-head wb-sidebar-head--tasks"><h2>任务</h2><SectionButton label="新建任务" onClick={() => openCreator("task")} disabled={!tasks}><Plus size={16} /></SectionButton></div>
              {creator === "task" && <EntryField kind="task" key="task" submit={create} cancel={() => setCreator(null)} pending={pending === "task"} />}
              <div className="wb-task-list" data-testid="workbench-task-list">
                {!tasks && !error && <p className="wb-empty-small">正在读取任务…</p>}
                {tasks?.length === 0 && <p className="wb-empty-small">这个项目还没有任务</p>}
                {tasks?.map((item) => (
                  <button key={item.id} type="button" className="wb-row" aria-current={item.id === taskId ? "true" : undefined} disabled={pending !== null} onClick={() => { selectTask(item.id); setCreator(null); setPane("thread") }}>
                    <Status status={item.status} compact /><span>{item.title}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="wb-sidebar-footer"><span />仅连接本地工作台服务</div>
        </aside>

        <main ref={mainSurface} className="wb-main" aria-label="任务工作区" data-testid="workbench-thread" inert={expanded}>
          <header className="wb-main-head">
            <SectionButton label={sidebarCollapsed ? "展开项目栏" : "收起项目栏"} onClick={() => setSidebarCollapsed((value) => !value)}><PanelLeft size={16} /></SectionButton>
            <div>
              <p>{project?.name ?? "任务工作台"}</p>
              <h1>{thread?.title ?? tasks?.find((item) => item.id === taskId)?.title ?? "概览"}</h1>
            </div>
            <div className="wb-main-actions">
              {centralMode === "artifact" && displayedStatus && <Status status={displayedStatus} />}
              <Button ref={openResultButton} className="wb-open-inspector" variant="outline" size="sm" type="button" aria-expanded={inspectorVisible} aria-controls="wb-results-inspector" onClick={(event) => openInspector(event.currentTarget)}><PanelRight size={16} aria-hidden />打开成果</Button>
            </div>
          </header>
          {taskId && (
            <div className="wb-center-modes" role="group" aria-label="任务操作">
              <button type="button" aria-pressed={centralMode === "conversation"} onClick={() => setCentralMode("conversation")}><MessageSquare size={15} aria-hidden />对话</button>
              <button type="button" aria-pressed={centralMode === "artifact"} onClick={() => setCentralMode("artifact")}><GitCompareArrows size={15} aria-hidden />生成成果</button>
            </div>
          )}
          {taskId && (
            <WorkbenchConversation
              key={taskId}
              taskId={taskId}
              draft={chatDrafts[taskId] ?? ""}
              setDraft={setTaskChatDraft}
              visible={centralMode === "conversation"}
              onOpenArtifactMode={() => { focusRequest.current = "artifact-input"; setCentralMode("artifact") }}
            />
          )}
          <div className="wb-artifact-surface" hidden={Boolean(taskId) && centralMode !== "artifact"}>
          <div className="wb-thread-scroll">
            {!taskId && (
              <div className="wb-welcome">
                <div className="wb-welcome-mark"><LayoutList size={27} aria-hidden /></div>
                <h2>从一个任务开始</h2>
                <p>在项目里打开一个任务，和 Nova 讨论需求；确定后再生成成果，检查输出和修改。</p>
                <Button type="button" disabled={project ? !tasks : projects === null} onClick={() => openCreator(project ? "task" : "project")}><Plus size={16} />{project ? "创建第一个任务" : "创建第一个项目"}</Button>
              </div>
            )}
            {taskId && !thread && !draftReadError && <p className="wb-empty-small">正在读取任务记录…</p>}
            {thread?.runs.length === 0 && (
              <div className="wb-welcome">
                <div className="wb-welcome-mark"><SquareTerminal size={27} aria-hidden /></div>
                <h2>描述你要完成的任务</h2>
                <p>当前运行器只会在本地生成并检查 Markdown 草稿，不调用网络模型或执行任意命令。</p>
              </div>
            )}
            {thread && thread.runs.length > 0 && (
              <div className="wb-thread-body">
                {thread.runs.map((run, index) => <RunCard key={run.id} run={run} index={index} selected={run.id === selectedRun?.id} select={(trigger) => selectRun(run.id, trigger)} />)}
              </div>
            )}
          </div>
          {draftReadError && <div className="wb-error wb-error--thread" role="alert">{draftReadError}<button type="button" onClick={() => { setDraftReadError(""); setRevision((n) => n + 1) }}>刷新任务</button></div>}
          {taskId && (
            <form className="wb-composer" onSubmit={start}>
              <label htmlFor="wb-prompt" className="wb-sr-only">任务指令</label>
              <textarea
                ref={artifactPrompt} id="wb-prompt" value={draft} maxLength={2000}
                placeholder={thread?.runs.length ? "补充要求或安排下一步…" : "例如：整理一份平板界面验收清单"}
                onChange={(event) => { const value = event.target.value; setDrafts((prev) => ({ ...prev, [taskId]: value })) }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
                    event.preventDefault(); event.currentTarget.form?.requestSubmit()
                  }
                }}
              />
              <div className="wb-composer-toolbar">
                <span>{activeRun ? "执行中，可先写下一步指令" : "Ctrl / ⌘ + Enter 运行任务"}</span>
                <Button variant="default" size="sm" type="submit" disabled={locked || !draft.trim()}><ArrowUp size={15} aria-hidden />运行任务</Button>
              </div>
            </form>
          )}
          </div>
          <div className="wb-log-toggle"><Button type="button" variant="ghost" size="sm" aria-expanded={logsOpen} onClick={() => setLogsOpen((value) => !value)}><SquareTerminal size={16} aria-hidden />{logsOpen ? "收起执行日志" : "展开执行日志"}</Button></div>
          {logsOpen && <div className="wb-desktop-log"><WorkbenchRunLog run={selectedRun} /></div>}
        </main>

        <aside id="wb-results-inspector" data-testid="workbench-inspector" className="wb-review" aria-label="成果与审阅" hidden={!inspectorVisible} onKeyDown={(event) => {
          if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); closeInspector() }
        }}>
          <header className="wb-review-head">
            <GitCompareArrows size={16} aria-hidden /><h2>成果面板</h2>
            <div className="wb-review-actions">
              {desktop && (
                <Button ref={geometryButton} className="wb-icon-button" variant="ghost" size="icon-sm" type="button" aria-label={expanded ? "还原成果" : "展开成果"} title={expanded ? "还原成果" : "展开成果"} onClick={changeInspectorGeometry}>
                  {expanded ? <Minimize2 size={16} aria-hidden /> : <Maximize2 size={16} aria-hidden />}
                </Button>
              )}
              <Button ref={closeResultButton} className="wb-icon-button" variant="ghost" size="icon-sm" type="button" aria-label="关闭成果" title="关闭成果" onClick={closeInspector}><X size={17} aria-hidden /></Button>
            </div>
          </header>
          <div className="wb-review-body"><WorkbenchReview key={selectedRun?.id ?? "none"} run={selectedRun} onReview={review} /></div>
        </aside>
        <section className="wb-mobile-log" aria-label="任务日志"><WorkbenchRunLog run={selectedRun} /></section>
      </div>
    </div>
  )
}
