import { useEffect, useRef, useState } from "react"
import * as Dialog from "@radix-ui/react-dialog"

import { ChatArea } from "@/components/chat/chat-area"
import { OpenuiLesson } from "@/components/generative/openui-lesson"
import { Button } from "@/components/ui/button"
import {
  ConversationDetails,
  ConversationDetailsContent,
} from "@/components/chat/conversation-details"
import {
  conversationGroups,
  initialMessages,
  LONG_THREAD_ID,
  longThreadMessages,
} from "@/components/chat/data"
import { Sidebar } from "@/components/chat/sidebar"
import type { ChatMessage } from "@/components/chat/types"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable"
import type { PanelImperativeHandle } from "react-resizable-panels"
import {
  Sheet,
  SheetContent,
} from "@/components/ui/sheet"
import { TooltipProvider } from "@/components/ui/tooltip"
import { useMediaQuery } from "@/hooks/use-media-query"
import type { AiPart } from "@/lib/ai-types"
import { AguiProvider, type NovaRunInput, type NovaRunStatus } from "@/lib/agui/provider"
import { getAiScenario } from "@/lib/ai-scenarios"
import {
  DEFAULT_MODEL_ID,
  DEFAULT_REASONING_EFFORT,
  getChatModelName,
  toReasoningEffort,
  type ChatModelId,
  type ReasoningEffortOption,
} from "@/lib/models"
import {
  isAbortError,
  type ProviderMessage,
} from "@/lib/mock-model-provider"
import { modelProvider, usingMockProvider } from "@/lib/provider"

type Theme = "light" | "dark"
type Recovery = { run: NovaRunInput; assistantId: string; text: string; stopped?: boolean; status: NovaRunStatus | null }

const allConversations = conversationGroups.flatMap((group) => group.items)

function formatTime() {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date())
}

function makeId(prefix: string) {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}`
}

/**
 * 按 id 合并 part：同 id 就原地覆盖（工具卡片 running → done），
 * 没有 id 或第一次见就追加。这是"卡片能更新"的前提。
 *
 * 返回 index 是为了登记 key → 位置的映射：后续 `part-patch` 靠它原地替换，
 * 不必再猜「这张卡片是第几个」。
 */
function upsertPart(
  list: AiPart[] | undefined,
  part: AiPart
): { parts: AiPart[]; index: number } {
  const current = list ?? []
  const id = "id" in part ? part.id : undefined
  if (!id) return { parts: [...current, part], index: current.length }

  const index = current.findIndex((item) => "id" in item && item.id === id)
  if (index === -1) return { parts: [...current, part], index: current.length }

  const next = current.slice()
  next[index] = { ...next[index], ...part } as AiPart
  return { parts: next, index }
}

function finalizeToolParts(parts: AiPart[] | undefined) {
  return parts?.map((part): AiPart =>
    part.type === "tool" && part.state === "running"
      ? { ...part, state: "interrupted" }
      : part
  )
}

export default function App() {
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    usingMockProvider && typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("demo") === "fixtures"
      ? initialMessages
      : []
  )
  const [draft, setDraft] = useState("")
  const [pendingDraftAction, setPendingDraftAction] = useState<(() => void) | null>(null)
  const continueEditingRef = useRef<HTMLButtonElement>(null)
  const [isStreaming, setIsStreaming] = useState(false)
  const [recovery, setRecovery] = useState<Recovery | null>(null)
  const [checkingRun, setCheckingRun] = useState(false)
  const [isNovaMode, setIsNovaMode] = useState(false)
  const [connectionNotice, setConnectionNotice] = useState("")
  const novaMode = useRef<boolean | null>(null)
  const novaActive = useRef<Recovery | null>(null)
  const modeProbe = useRef<AbortController | null>(null)
  const threadGeneration = useRef(0)
  const recoverCheck = useRef<AbortController | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [boardOpen, setBoardOpen] = useState(false)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const [focusSignal, setFocusSignal] = useState(0)
  const [activeId, setActiveId] = useState("new")
  const [model, setModel] = useState<ChatModelId>(DEFAULT_MODEL_ID)
  const [reasoningEffort, setReasoningEffort] =
    useState<ReasoningEffortOption>(DEFAULT_REASONING_EFFORT)
  const [theme, setTheme] = useState<Theme>(() => {
    if (typeof window === "undefined") return "light"

    const saved = window.localStorage.getItem("nova-theme")
    if (saved === "light" || saved === "dark") return saved

    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light"
  })

  const wideScreen = useMediaQuery("(min-width: 960px)")
  const tablet = useMediaQuery("(pointer: coarse) and (min-width: 768px) and (max-width: 1440px)")
  const workspaceWidth = useMediaQuery("(min-width: 960px) and (orientation: landscape)")
  const isDesktop = wideScreen && !tablet
  const tabletLandscape = tablet && workspaceWidth
  const latestLesson = messages.flatMap(message => message.parts ?? []).findLast(part => part.type === "openui")
  const showBoard = tabletLandscape && boardOpen && latestLesson?.type === "openui"
  const abortRef = useRef<AbortController | null>(null)
  const streamingId = useRef<string | null>(null)
  /** 流里的卡片身份 → 它在 parts 里的位置。part-patch 靠它原地替换 */
  const partKeys = useRef<Map<string, number>>(new Map())
  const sidebarRef = useRef<PanelImperativeHandle | null>(null)
  const detailsRef = useRef<PanelImperativeHandle | null>(null)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [detailsCollapsed, setDetailsCollapsed] = useState(true)

  function togglePanel(panel: PanelImperativeHandle | null): boolean {
    if (!panel) return false
    if (panel.isCollapsed()) panel.expand()
    else panel.collapse()
    return true
  }

  function toggleSidebar() {
    if (!isDesktop) {
      setMobileSidebarOpen(true)
      return
    }
    togglePanel(sidebarRef.current)
  }

  function toggleDetails() {
    if (!isDesktop) {
      setDetailsOpen((open) => !open)
      return
    }
    togglePanel(detailsRef.current)
  }

  // ⌘/Ctrl + B 切换侧栏，⌘/Ctrl + I 切换详情面板
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (!event.metaKey && !event.ctrlKey) return
      if (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.closest("input, textarea, [role=textbox]"))) return

      const key = event.key.toLowerCase()
      if (key !== "b" && key !== "i") return

      event.preventDefault()
      if (key === "b") {
        if (togglePanel(sidebarRef.current)) return
        setMobileSidebarOpen(true)
        return
      }
      if (togglePanel(detailsRef.current)) return
      setDetailsOpen((open) => !open)
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [])

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark")
    window.localStorage.setItem("nova-theme", theme)
  }, [theme])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      modeProbe.current?.abort()
      recoverCheck.current?.abort()
    }
  }, [])

  const activeConversation = allConversations.find((item) => item.id === activeId)
  const conversationTitle = activeConversation?.title ?? "新对话"

  function stopStreaming() {
    const active = novaActive.current
    if (active) {
      setRecovery({ ...active, stopped: true })
      novaActive.current = null
    }
    abortRef.current?.abort()
    abortRef.current = null

    const id = streamingId.current
    if (id) {
      setMessages((prev) =>
        prev.map((message) =>
          message.id === id
            ? {
                ...message,
                content: message.content || (active ? "已停止接收。" : "已停止生成。"),
                parts: finalizeToolParts(message.parts),
                status: active ? "unconfirmed" : "stopped",
              }
            : message
        )
      )
    }

    streamingId.current = null
    setIsStreaming(false)
  }

  async function queryRun(item: Recovery) {
    if (recoverCheck.current || !(modelProvider instanceof AguiProvider)) return
    const generation = threadGeneration.current
    const controller = new AbortController()
    recoverCheck.current = controller
    setCheckingRun(true)
    setConnectionNotice("")
    let status: NovaRunStatus | null = null
    try {
      status = await modelProvider.getNovaRun(item.run, controller.signal)
    } catch {
      // Unreachable/404 cannot prove the server never accepted the run.
    } finally {
      if (recoverCheck.current === controller) {
        recoverCheck.current = null
        setCheckingRun(false)
      }
    }
    if (controller.signal.aborted || generation !== threadGeneration.current) return
    if (status) item.run.onStarted()
    setRecovery(current => current?.run.runId === item.run.runId ? { ...current, status } : current)
    if (status && status.status !== "running") {
      setMessages(prev => prev.map(message => message.id === item.assistantId
        ? { ...message, content: status.content || message.content,
            status: status.status === "completed" ? undefined : "failed" }
        : message))
    }
  }

  async function handleSend(content?: string, retry?: Recovery) {
    const text = (retry?.text ?? content ?? draft).trim()
    if (!text || abortRef.current || modeProbe.current || recoverCheck.current) return
    if (retry && (recovery?.run.runId !== retry.run.runId || retry.status?.status !== "failed" || !retry.status.retryable)) return
    if (!retry && recovery && (!recovery.status || recovery.status.status === "running")) {
      setConnectionNotice("请先查询上一条消息的运行状态，避免重复发送。")
      return
    }
    setConnectionNotice("")
    const provider = modelProvider
    const generation = threadGeneration.current
    let nova = novaMode.current ?? false
    if (provider instanceof AguiProvider && provider.canProbeNovaKit && novaMode.current === null) {
      const probe = new AbortController()
      modeProbe.current = probe
      try {
        nova = await provider.usesNovaKit(probe.signal)
        if (!probe.signal.aborted) {
          novaMode.current = nova
          setIsNovaMode(nova)
        }
      } catch {
        if (!probe.signal.aborted) setConnectionNotice("未能确认服务状态，草稿已保留。")
        return
      } finally {
        if (modeProbe.current === probe) modeProbe.current = null
      }
      if (probe.signal.aborted || generation !== threadGeneration.current) return
    }
    const assistantId = makeId("assistant")
    const userMessage: ChatMessage = {
      id: retry?.run.messageId ?? makeId("user"),
      role: "user",
      content: text,
      time: formatTime(),
    }
    const run: NovaRunInput | undefined = nova && provider instanceof AguiProvider ? {
      threadId: retry?.run.threadId ?? provider.currentThreadId,
      runId: makeId("run"),
      messageId: userMessage.id,
      retryOfRunId: retry?.run.runId,
      onStarted: () => {
        if (!retry) setDraft(value => value === draft ? "" : value)
      },
    } : undefined
    const active = run ? { run, assistantId, text, status: null } : null
    novaActive.current = active
    setRecovery(null)
    const assistantMessage: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      time: "刚刚",
      status: "streaming",
    }
    const history: ProviderMessage[] = [...messages, userMessage].map(
      (message) => ({
        role: message.role,
        content: message.content,
      })
    )

    setMessages((prev) => retry ? [...prev, assistantMessage] : [...prev, userMessage, assistantMessage])
    if (!run) setDraft("")
    setIsStreaming(true)
    streamingId.current = assistantId
    partKeys.current = new Map()

    const controller = new AbortController()
    abortRef.current = controller

    try {
      for await (const event of modelProvider.streamChat({
        messages: history,
        model,
        signal: controller.signal,
        reasoningEffort: toReasoningEffort(reasoningEffort),
        novaRun: run,
      })) {
        if (controller.signal.aborted) break

        if (event.type === "text-delta") {
          setMessages((prev) =>
            prev.map((message) =>
              message.id === assistantId
                ? { ...message, content: message.content + event.delta }
                : message
            )
          )
        } else if (event.type === "part-patch") {
          // 同一张卡片变了：按 key 找到位置原地替换，不追加
          const index = partKeys.current.get(event.key)
          setMessages((prev) =>
            prev.map((message) => {
              if (message.id !== assistantId) return message
              const parts = message.parts ?? []

              if (index === undefined || index >= parts.length) {
                // 没登记过（漏了起始事件）：退回追加，至少内容还在
                return { ...message, parts: upsertPart(parts, event.part).parts }
              }

              const next = parts.slice()
              next[index] = { ...next[index], ...event.part } as AiPart
              return { ...message, parts: next }
            })
          )
        } else if (event.type === "part" && event.trailing) {
          setMessages((prev) =>
            prev.map((message) =>
              message.id === assistantId
                ? {
                    ...message,
                    trailingParts: [...(message.trailingParts ?? []), event.part],
                  }
                : message
            )
          )
        } else if (event.type === "part") {
          setMessages((prev) =>
            prev.map((message) => {
              if (message.id !== assistantId) return message
              const { parts, index } = upsertPart(message.parts, event.part)
              if (event.key) partKeys.current.set(event.key, index)
              return { ...message, parts }
            })
          )
        }
      }

      if (!controller.signal.aborted) {
        setMessages((prev) =>
          prev.map((message) =>
            message.id === assistantId
              ? { ...message, parts: finalizeToolParts(message.parts), status: undefined, time: formatTime() }
              : message
          )
        )
      }
    } catch (error) {
      if (!controller.signal.aborted && active && threadGeneration.current === generation) {
        setRecovery(active)
        setMessages(prev => prev.map(message => message.id === assistantId
          ? { ...message, parts: finalizeToolParts(message.parts), status: "unconfirmed" } : message))
        void queryRun(active)
      } else if (!controller.signal.aborted && !isAbortError(error)) {
        // 接真后端时，把原始错误显示出来 —— 排查 endpoint / key 全靠这句
        const detail =
          error instanceof Error ? error.message.slice(0, 160) : "未知错误"
        setMessages((prev) =>
          prev.map((message) =>
            message.id === assistantId
              ? {
                  ...message,
                  content: [message.content, `回复失败：${detail}`].filter(Boolean).join("\n\n"),
                  parts: finalizeToolParts(message.parts),
                  status: "stopped",
                }
              : message
          )
        )
      }
    } finally {
      if (abortRef.current === controller) {
        novaActive.current = null
        abortRef.current = null
        streamingId.current = null
        setIsStreaming(false)
      }
    }
  }

  function startNewProviderThread() {
    ++threadGeneration.current
    modeProbe.current?.abort()
    modeProbe.current = null
    recoverCheck.current?.abort()
    recoverCheck.current = null
    setRecovery(null)
    setCheckingRun(false)
    setConnectionNotice("")
    setBoardOpen(false)
    if (modelProvider instanceof AguiProvider) modelProvider.resetThread()
  }

  function handleNewChat() {
    stopStreaming()
    startNewProviderThread()
    setActiveId("new")
    setDraft("")
    setMessages([])
    setFocusSignal((value) => value + 1)
    setMobileSidebarOpen(false)
  }

  function handleSelectConversation(id: string) {
    stopStreaming()
    startNewProviderThread()
    setActiveId(id)
    setMobileSidebarOpen(false)

    // 预制长对话：直接铺满历史消息，用来观察窗口化渲染与骨架屏懒加载
    if (id === LONG_THREAD_ID) {
      setDraft("")
      setMessages(longThreadMessages)
      return
    }

    const scenario = getAiScenario(id)

    if (!scenario) {
      setDraft("")
      return
    }

    setMessages([
      {
        id: makeId("scenario"),
        role: "assistant",
        content: `已载入「${scenario.title}」提示词。按 Enter 发送，Nova 会先分类，再展示对应的 AI 组件。`,
        time: formatTime(),
      },
    ])
    setDraft(scenario.userPrompt)
    setFocusSignal((value) => value + 1)
  }

  function guardDraft(action: () => void) {
    if (!draft.trim()) {
      action()
      return
    }
    setMobileSidebarOpen(false)
    setPendingDraftAction(() => action)
  }

  const sidebar = (
    <Sidebar
      activeId={activeId}
      onSelect={(id) => guardDraft(() => handleSelectConversation(id))}
      onNewChat={() => guardDraft(handleNewChat)}
      mobile={!isDesktop}
    />
  )

  const chat = (
    <ChatArea
      messages={messages}
      title={conversationTitle}
      model={model}
      onModelChange={setModel}
      reasoningEffort={reasoningEffort}
      onReasoningEffortChange={setReasoningEffort}
      draft={draft}
      onDraftChange={setDraft}
      onSend={(content) => content === undefined ? void handleSend() : guardDraft(() => void handleSend(content))}
      onOpenLegacyDemo={(href) => guardDraft(() => window.location.assign(href))}
      isStreaming={isStreaming}
      onStop={stopStreaming}
      stopLabel={isNovaMode ? "停止接收" : undefined}
      recoveryNotice={recovery || connectionNotice ? (
        <div className="mx-auto flex w-full max-w-2xl flex-wrap items-center gap-2 px-4 py-2 text-xs text-muted-foreground sm:px-6">
          <span role="status">{connectionNotice || (recovery?.status?.status === "completed" ? "已恢复服务端回复。" : recovery?.status?.status === "failed" ? "服务端确认此轮未完成。" : recovery?.status?.status === "running" ? "服务端仍在运行。" : recovery?.stopped ? "已停止接收；后台状态未确认。" : "连接已断开；后台状态未确认。")}</span>
          {recovery && recovery.status?.status !== "completed" && <Button size="sm" variant="outline" disabled={checkingRun} onClick={() => void queryRun(recovery)}>查询状态</Button>}
          {recovery?.status?.status === "failed" && recovery.status.retryable && <Button size="sm" variant="outline" disabled={checkingRun || isStreaming} onClick={() => void handleSend(undefined, recovery)}>重试此消息</Button>}
        </div>
      ) : undefined}
      focusSignal={focusSignal}
      isDetailsCollapsed={isDesktop ? detailsCollapsed : !detailsOpen}
      usesDrawerSidebar={!isDesktop}
      showBoard={Boolean(showBoard)}
      onToggleBoard={tabletLandscape && latestLesson ? () => setBoardOpen(open => !open) : undefined}
      onToggleDetails={toggleDetails}
      onOpenSidebar={() => setMobileSidebarOpen(true)}
      isSidebarCollapsed={sidebarCollapsed}
      onToggleSidebar={toggleSidebar}
      theme={theme}
      onToggleTheme={() =>
        setTheme((current) => (current === "dark" ? "light" : "dark"))
      }
    />
  )

  return (
    <TooltipProvider delayDuration={200}>
      <div className="h-dvh w-full overflow-hidden bg-background text-foreground">
        {isDesktop ? (
          <ResizablePanelGroup orientation="horizontal">
            <ResizablePanel
              panelRef={sidebarRef}
              collapsible
              collapsedSize={0}
              collapsedThreshold="24px"
              defaultSize="248px"
              minSize="240px"
              maxSize="400px"
              className="overflow-hidden"
              onResize={(size) => setSidebarCollapsed(size.inPixels === 0)}
            >
              {sidebar}
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel minSize="360px">{chat}</ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel
              panelRef={detailsRef}
              collapsible
              collapsedSize={0}
              collapsedThreshold="24px"
              defaultSize={0}
              minSize="280px"
              maxSize="480px"
              className="overflow-hidden"
              onResize={(size) => setDetailsCollapsed(size.inPixels === 0)}
            >
              <ConversationDetailsContent
                title={conversationTitle}
                model={getChatModelName(model)}
                messageCount={messages.length}
                onClose={toggleDetails}
              />
            </ResizablePanel>
          </ResizablePanelGroup>
        ) : tablet ? (
          <div className={showBoard ? "grid h-full min-h-0 grid-cols-[minmax(0,1fr)_minmax(20rem,36%)]" : "grid h-full min-h-0 grid-cols-1"} data-testid="tablet-shell">
            <div className="min-h-0 min-w-0">{chat}</div>
            <aside hidden={!showBoard} aria-label="互动练习工作板" className="min-h-0 min-w-0 overflow-y-auto border-l bg-muted/30 p-3">
              <header className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold">互动练习</h2>
                <Button variant="ghost" size="sm" onClick={() => setBoardOpen(false)}>关闭工作板</Button>
              </header>
              <p className="text-xs text-muted-foreground">在这块板上独立练习，不修改聊天里的作答。</p>
              {latestLesson?.type === "openui" && <OpenuiLesson source={latestLesson.source} />}
            </aside>
          </div>
        ) : (
          chat
        )}

        <ConversationDetails
          open={detailsOpen}
          onOpenChange={setDetailsOpen}
          title={conversationTitle}
          model={getChatModelName(model)}
          messageCount={messages.length}
        />

        <Dialog.Root open={pendingDraftAction !== null} onOpenChange={(open) => {
          if (!open) setPendingDraftAction(null)
        }}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/45" />
            <Dialog.Content
              role="alertdialog"
              className="fixed top-1/2 left-1/2 z-[61] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-background p-5 text-foreground shadow-lg"
              onOpenAutoFocus={(event) => {
                event.preventDefault()
                continueEditingRef.current?.focus()
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                setFocusSignal((value) => value + 1)
              }}
            >
              <Dialog.Title className="text-base font-semibold">放弃未发送的草稿？</Dialog.Title>
              <Dialog.Description className="mt-2 text-sm text-muted-foreground">
                继续操作会清除输入框里的内容。
              </Dialog.Description>
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <Dialog.Close asChild>
                  <Button type="button" variant="outline" ref={continueEditingRef}>继续编辑</Button>
                </Dialog.Close>
                <Button type="button" variant="destructive" onClick={() => {
                  const action = pendingDraftAction
                  setPendingDraftAction(null)
                  action?.()
                }}>放弃草稿</Button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

        <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
          <SheetContent
            side="left"
            className="w-[312px] gap-0 p-0 sm:max-w-[312px]"
          >
            {sidebar}
          </SheetContent>
        </Sheet>
      </div>
    </TooltipProvider>
  )
}
