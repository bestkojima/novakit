import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import type { FormEvent } from "react"
import { ArrowUp, CircleAlert, Ellipsis, GitCompareArrows, MessageSquare } from "lucide-react"
import { InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"
import { AiPromptInput, AiTextMessage, AiToolActivity } from "@/components/ai/workbench-elements"
import { ConversationRequestError, conversationActive, loadConversation, newTurnId, postConversationTurn } from "./workbench-conversation-api"
import type { PendingConversationTurn, WorkbenchConversationTurn } from "./workbench-conversation-api"
import "./workbench-composer.css"

const MAX_MESSAGE_LENGTH = 2000
const storageKey = (taskId: string) => `novakit.workbench.pending-conversation.${taskId}`
const readPending = (taskId: string): PendingConversationTurn | null => {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey(taskId)) ?? "null") as PendingConversationTurn | null
    return value && typeof value.id === "string" && typeof value.content === "string" ? value : null
  } catch { return null }
}
function persistPending(taskId: string, value: PendingConversationTurn | null) {
  try {
    if (value) sessionStorage.setItem(storageKey(taskId), JSON.stringify(value))
    else sessionStorage.removeItem(storageKey(taskId))
  } catch { /* In-memory recovery still applies when storage is unavailable. */ }
}
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "暂时无法读取任务对话。"
}

function ConversationTurn({ turn, onToolsOpen }: { turn: WorkbenchConversationTurn; onToolsOpen?: () => void }) {
  return (
    <article className="wb-conversation-turn" data-testid="workbench-conversation-turn">
      <AiTextMessage role="user" text={turn.user} textTestId="workbench-user-message" />
      <AiTextMessage
        role="assistant"
        author="Nova"
        avatar="N"
        text={turn.assistant ?? undefined}
        textTestId="workbench-assistant-message"
        activity={<AiToolActivity items={turn.tools} onOpen={onToolsOpen} itemTestId="workbench-tool-activity" />}
      >
        {conversationActive(turn) && (
          <p className="wb-chat-pending" role="status"><span className="wb-chat-pulse" aria-hidden />{turn.status === "queued" ? "等待回复" : "正在回复"}</p>
        )}
        {turn.status === "failed" && (
          <p className="wb-chat-failed" role="alert"><CircleAlert size={15} aria-hidden />{turn.error || "未能生成回复。你可以发送一条新消息继续。"}</p>
        )}
        {turn.status === "completed" && !turn.assistant && <p className="wb-chat-pending">已完成，但服务未返回回复正文。</p>}
      </AiTextMessage>
    </article>
  )
}

function ConversationComposer({
  draft, setDraft, locked, submitting, send, input, onOpenArtifactMode,
}: {
  draft: string
  setDraft: (value: string) => void
  locked: boolean
  submitting: boolean
  send: (event: FormEvent) => void
  input: React.RefObject<HTMLTextAreaElement | null>
  onOpenArtifactMode?: () => void
}) {
  const actionsId = useId()
  const form = useRef<HTMLFormElement>(null)
  const actions = useRef<HTMLDivElement>(null)
  const more = useRef<HTMLButtonElement>(null)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    const element = form.current
    if (!element || typeof ResizeObserver === "undefined") return
    let lastWidth = element.getBoundingClientRect().width
    const observer = new ResizeObserver(() => {
      const width = element.getBoundingClientRect().width
      if (Math.abs(width - lastWidth) < 1) return
      lastWidth = width
      setExpanded(false)
      // Do not leave keyboard focus inside a disclosure just hidden by a pane resize.
      const focused = document.activeElement
      if (focused === more.current || actions.current?.contains(focused)) {
        const destination = more.current?.getClientRects().length ? more.current : input.current
        destination?.focus({ preventScroll: true })
      }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [input])

  return (
    <form ref={form} className="wb-composer wb-chat-composer" onSubmit={send}>
      <AiPromptInput className="wb-chat-prompt-group" actionsClassName="wb-composer-toolbar" actions={<>
        <div
          className="wb-composer-controls"
          data-expanded={expanded}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false)
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && expanded) {
              event.preventDefault()
              event.stopPropagation()
              setExpanded(false)
              more.current?.focus({ preventScroll: true })
            }
          }}
        >
          <InputGroupButton ref={more} variant="ghost" size="sm" type="button" className="wb-composer-more h-8"
            aria-controls={actionsId} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
            <Ellipsis size={16} aria-hidden />更多
          </InputGroupButton>
          <span className="wb-composer-model">本地确定性模型</span>
          <div id={actionsId} ref={actions} className="wb-composer-actions">
            {onOpenArtifactMode && <InputGroupButton variant="ghost" size="sm" type="button" className="wb-composer-mode-action h-8"
              onClick={() => { setExpanded(false); onOpenArtifactMode() }}>
              <GitCompareArrows size={15} aria-hidden />转到生成成果
            </InputGroupButton>}
            <span className="wb-composer-shortcut">Shift + Enter 换行</span>
          </div>
        </div>
        <InputGroupButton size="sm" variant="default" className="wb-chat-send" type="submit" disabled={locked || !draft.trim()}>
          <ArrowUp size={16} aria-hidden />{submitting ? "发送中" : "发送消息"}
        </InputGroupButton>
      </>}>
        <label htmlFor="wb-conversation-prompt" className="wb-sr-only">对话消息</label>
        <InputGroupTextarea
          ref={input}
          id="wb-conversation-prompt"
          value={draft}
          maxLength={MAX_MESSAGE_LENGTH}
          placeholder="描述当前问题，或继续上一轮对话"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
        />
      </AiPromptInput>
    </form>
  )
}

export function WorkbenchConversation({
  taskId, draft, setDraft, visible, onOpenArtifactMode,
}: { taskId: string; draft: string; setDraft: (value: string) => void; visible: boolean; onOpenArtifactMode?: () => void }) {
  const [turns, setTurns] = useState<WorkbenchConversationTurn[] | null>(null)
  const [pending, setPending] = useState<PendingConversationTurn | null>(() => readPending(taskId))
  const [submitting, setSubmitting] = useState(false)
  const [readError, setReadError] = useState("")
  const [sendError, setSendError] = useState("")
  const [revision, setRevision] = useState(0)
  const pendingRef = useRef(pending)
  const submittingRef = useRef(false)
  const version = useRef(0)
  const controller = useRef<AbortController | null>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const stickToEnd = useRef(true)
  const active = Boolean(turns?.some(conversationActive))

  const updatePending = useCallback((value: PendingConversationTurn | null) => {
    pendingRef.current = value
    persistPending(taskId, value)
    setPending(value)
  }, [taskId])

  useEffect(() => {
    const ctrl = new AbortController()
    controller.current = ctrl
    return () => { ctrl.abort(); controller.current = null }
  }, [taskId])

  useEffect(() => {
    const ctrl = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const read = async (attempt = 0) => {
      const generation = version.current
      try {
        const next = await loadConversation(taskId, ctrl.signal)
        if (ctrl.signal.aborted) return
        if (version.current !== generation || submittingRef.current) {
          timer = setTimeout(() => void read(), 350)
          return
        }
        setTurns(next)
        setReadError("")
        const saved = pendingRef.current
        if (saved && next.some((turn) => turn.id === saved.id)) {
          updatePending(null)
          setSendError("")
          if (input.current?.value.trim() === saved.content) setDraft("")
        }
        if (next.some(conversationActive)) timer = setTimeout(() => void read(), 480)
      } catch (error) {
        if (ctrl.signal.aborted) return
        setReadError(errorMessage(error))
        if (attempt < 3) timer = setTimeout(() => void read(attempt + 1), 950 + attempt * 250)
      }
    }
    void read()
    return () => { ctrl.abort(); clearTimeout(timer) }
    // A turn ID, poll revision or active-state transition starts a new read loop.
    // Closures used here only reconcile an immutable turn against the same mounted task.
  }, [taskId, revision, active, setDraft, updatePending])

  useLayoutEffect(() => {
    if (visible && stickToEnd.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [turns, visible])

  function keepLatestVisible() {
    if (visible && stickToEnd.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }

  function acceptTurn(turn: WorkbenchConversationTurn, content: string) {
    setTurns((previous) => {
      const list = previous ?? []
      return list.some((item) => item.id === turn.id)
        ? list.map((item) => item.id === turn.id ? turn : item)
        : [...list, turn]
    })
    updatePending(null)
    if (input.current?.value.trim() === content) setDraft("")
    setSendError("")
  }

  async function submit(acceptedRetry?: PendingConversationTurn) {
    const ctrl = controller.current
    const content = draft.trim()
    if (!ctrl || ctrl.signal.aborted || submittingRef.current || !turns || active || (!acceptedRetry && (pendingRef.current || !content))) return
    const request = acceptedRetry ?? { id: newTurnId(), content }
    updatePending(request)
    stickToEnd.current = true
    version.current += 1
    submittingRef.current = true
    setSubmitting(true)
    setSendError("")
    try {
      const turn = await postConversationTurn(taskId, request, ctrl.signal)
      if (!ctrl.signal.aborted) acceptTurn(turn, request.content)
    } catch (error) {
      if (ctrl.signal.aborted) return
      try {
        const persisted = await loadConversation(taskId, ctrl.signal)
        if (ctrl.signal.aborted) return
        setTurns(persisted)
        const accepted = persisted.find((turn) => turn.id === request.id)
        if (accepted) { acceptTurn(accepted, request.content); return }
      } catch { /* Keep the original send uncertainty and the identical retry payload. */ }
      if (ctrl.signal.aborted) return
      if (error instanceof ConversationRequestError && [400, 401, 403, 404, 422].includes(error.status)) {
        updatePending(null)
        if (!input.current?.value.trim()) setDraft(request.content)
        setSendError(errorMessage(error))
      } else {
        setSendError("暂未确认服务是否收到这条消息。重试会使用同一个发送编号。")
      }
    } finally {
      if (!ctrl.signal.aborted) {
        version.current += 1
        submittingRef.current = false
        setSubmitting(false)
        // Catch progress or a late acknowledgement even if the POST response was lost.
        setRevision((current) => current + 1)
      }
    }
  }

  return (
    <section className="wb-conversation-surface" aria-label="任务对话" hidden={!visible}>
      <div className="wb-thread-scroll wb-conversation-scroll" ref={scroll} onScroll={(event) => {
        const element = event.currentTarget
        stickToEnd.current = element.scrollHeight - element.scrollTop - element.clientHeight < 90
      }}>
        {turns === null && !readError && <p className="wb-empty-small" role="status">正在读取对话…</p>}
        {turns?.length === 0 && (
          <div className="wb-welcome wb-chat-welcome">
            <div className="wb-welcome-mark"><MessageSquare size={24} aria-hidden /></div>
            <h2>开始任务对话</h2>
            <p>先说你想做什么。Nova 会在当前任务里继续对话，已执行的工具也会显示在这里。</p>
            <small>要产出文件，切换到「生成成果」。</small>
          </div>
        )}
        {turns && turns.length > 0 && <div className="wb-thread-body wb-conversation-body">{turns.map((turn, index) => <ConversationTurn key={turn.id} turn={turn} onToolsOpen={index === turns.length - 1 ? keepLatestVisible : undefined} />)}</div>}
      </div>
      {readError && <div className="wb-error wb-error--thread" role="alert">{readError}<button type="button" onClick={() => setRevision((current) => current + 1)}>刷新对话</button></div>}
      {sendError && !pending && <div className="wb-error wb-error--thread" role="alert">{sendError}</div>}
      {pending && !submitting && (
        <div className="wb-error wb-error--thread" role="alert">
          {sendError || "上一条消息还没有收到确认。"}
          <button type="button" disabled={!turns || active} onClick={() => void submit(pending)}>重试发送</button>
        </div>
      )}
      <ConversationComposer draft={draft} setDraft={setDraft} locked={!turns || active || submitting || Boolean(pending)} submitting={submitting} send={(event) => { event.preventDefault(); void submit() }} input={input} onOpenArtifactMode={onOpenArtifactMode} />
    </section>
  )
}
