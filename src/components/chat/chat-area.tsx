import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { ChatHeader } from "@/components/chat/chat-header"
import { Composer } from "@/components/chat/composer"
import { MessageBubble } from "@/components/chat/message-bubble"
import { suggestionPrompts } from "@/components/chat/data"
import type { ChatMessage } from "@/components/chat/types"
import { Marker, MarkerContent } from "@/components/ui/marker"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { Skeleton } from "@/components/ui/skeleton"
import { SHOWCASE_ENTRY, SHOWCASE_PROMPT } from "@/lib/ai-scenarios"
import { aguiSource, usingMockProvider } from "@/lib/provider"
import type { ChatModelId, ReasoningEffortOption } from "@/lib/models"

type ChatAreaProps = {
  messages: ChatMessage[]
  title: string
  model: ChatModelId
  onModelChange: (model: ChatModelId) => void
  reasoningEffort: ReasoningEffortOption
  onReasoningEffortChange: (effort: ReasoningEffortOption) => void
  draft: string
  onDraftChange: (value: string) => void
  onSend: (content?: string) => void
  onOpenLegacyDemo: (href: string) => void
  isStreaming: boolean
  onStop: () => void
  stopLabel?: string
  recoveryNotice?: React.ReactNode
  focusSignal: number
  isDetailsCollapsed: boolean
  onToggleDetails: () => void
  usesDrawerSidebar: boolean
  showBoard: boolean
  onToggleBoard?: () => void
  onOpenSidebar: () => void
  isSidebarCollapsed: boolean
  onToggleSidebar: () => void
  theme: "light" | "dark"
  onToggleTheme: () => void
}

/** 每次向更早方向加载的消息条数 */
const LAZY_PAGE_SIZE = 8
/** 骨架屏停留时间，模拟加载耗时；设成 0 就是瞬时加载 */
const LAZY_LOAD_DELAY = 420

function MessageSkeleton({ align = "start" }: { align?: "start" | "end" }) {
  if (align === "end") {
    return (
      <div className="flex w-full justify-end">
        <Skeleton className="h-10 w-2/5 max-w-[280px] rounded-3xl" />
      </div>
    )
  }

  return (
    <div className="flex w-full gap-2">
      <Skeleton className="size-8 shrink-0 rounded-full" />
      <div className="flex w-full flex-col gap-2 py-1">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-3 w-full max-w-[520px]" />
        <Skeleton className="h-3 w-3/5 max-w-[340px]" />
      </div>
    </div>
  )
}

export function ChatArea({
  messages,
  title,
  model,
  onModelChange,
  reasoningEffort,
  onReasoningEffortChange,
  draft,
  onDraftChange,
  onSend,
  onOpenLegacyDemo,
  isStreaming,
  onStop,
  stopLabel,
  recoveryNotice,
  focusSignal,
  isDetailsCollapsed,
  onToggleDetails,
  usesDrawerSidebar,
  showBoard,
  onToggleBoard,
  onOpenSidebar,
  isSidebarCollapsed,
  onToggleSidebar,
  theme,
  onToggleTheme,
}: ChatAreaProps) {
  const isEmpty = messages.length === 0 && !isStreaming

  // 只渲染窗口内的消息，更早的消息滑到顶部时再加载
  const threadKey = messages[0]?.id ?? "empty"
  const [lazy, setLazy] = useState(() => ({
    threadKey,
    windowStart: Math.max(0, messages.length - LAZY_PAGE_SIZE),
    loading: false,
  }))
  const { windowStart, loading: isLoadingOlder } = lazy
  const loadMoreRef = useRef<HTMLDivElement | null>(null)

  // 切会话：回到"只显示最近一屏"。setState-during-render 是 React 官方推荐的派生状态写法
  if (lazy.threadKey !== threadKey) {
    setLazy({
      threadKey,
      windowStart: Math.max(0, messages.length - LAZY_PAGE_SIZE),
      loading: false,
    })
  }

  // 切会话的那一帧旧值可能越界，渲染时先夹紧
  const hiddenCount = Math.min(windowStart, messages.length)
  const hasHidden = hiddenCount > 0
  const visibleMessages = hasHidden ? messages.slice(hiddenCount) : messages
  const skeletonCount = Math.min(hiddenCount, LAZY_PAGE_SIZE) || 1

  // 顶部哨兵进入视口 → 触发加载（用 Observer 而不是 scroll 事件，省性能）
  useEffect(() => {
    if (!hasHidden || isLoadingOlder) return

    const node = loadMoreRef.current
    if (!node || typeof IntersectionObserver === "undefined") return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setLazy((prev) => (prev.loading ? prev : { ...prev, loading: true }))
        }
      },
      { rootMargin: "160px 0px 0px 0px" }
    )

    observer.observe(node)
    return () => observer.disconnect()
  }, [hasHidden, isLoadingOlder])

  // 骨架屏展示 → 真正把窗口往前挪一页
  useEffect(() => {
    if (!isLoadingOlder) return

    const timer = window.setTimeout(() => {
      setLazy((prev) => ({
        ...prev,
        windowStart: Math.max(0, prev.windowStart - LAZY_PAGE_SIZE),
        loading: false,
      }))
    }, LAZY_LOAD_DELAY)

    return () => window.clearTimeout(timer)
  }, [isLoadingOlder])

  return (
    <section className="flex h-full min-h-0 flex-col bg-background">
      <ChatHeader
        title={title}
        isDetailsCollapsed={isDetailsCollapsed}
        onToggleDetails={onToggleDetails}
        onOpenSidebar={onOpenSidebar}
        usesDrawerSidebar={usesDrawerSidebar}
        showBoard={showBoard}
        onToggleBoard={onToggleBoard}
        isSidebarCollapsed={isSidebarCollapsed}
        onToggleSidebar={onToggleSidebar}
        theme={theme}
        onToggleTheme={onToggleTheme}
      />

      <div className={`flex min-h-0 flex-1 flex-col ${isEmpty ? "overflow-y-auto" : "overflow-hidden"}`}>
        {isEmpty && <div aria-hidden="true" className="min-h-6 flex-[0.7_1_0px] sm:min-h-10" />}
        {isEmpty && (
          <div className="mx-auto w-full max-w-2xl px-4 pb-5 sm:px-6 sm:pb-7">
            <h2 className="text-[clamp(1.5rem,4vw,2.375rem)] font-semibold leading-tight tracking-tight">今天想聊点什么？</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {aguiSource === "trace"
                ? "发送一条消息，播放预先录制的回复。"
                : "提出问题、整理思路，或从下方示例开始。"}
            </p>
          </div>
        )}

        {!isEmpty && (
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <MessageScrollerProvider autoScroll>
              <MessageScroller className="relative">
                <MessageScrollerViewport className="scroll-py-4 md:scroll-py-6">
                  <MessageScrollerContent className="mx-auto w-full max-w-2xl gap-5 px-4 py-5 sm:px-6 md:gap-6 md:py-8">
                    <Marker variant="separator"><MarkerContent>今天</MarkerContent></Marker>

                    {hasHidden ? (
                      <div ref={loadMoreRef} className="flex flex-col gap-6">
                        {isLoadingOlder ? (
                          Array.from({ length: skeletonCount }).map((_, index) => (
                            <MessageSkeleton
                              key={`lazy-skeleton-${index}`}
                              align={index % 3 === 1 ? "end" : "start"}
                            />
                          ))
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setLazy((prev) =>
                                prev.loading ? prev : { ...prev, loading: true }
                              )
                            }
                            className="mx-auto rounded-full border border-dashed border-border bg-background px-3 py-1.5 text-[11px] text-muted-foreground transition-colors hover:border-ring hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          >
                            上滑加载更早的 {hiddenCount} 条消息
                          </button>
                        )}
                      </div>
                    ) : null}

                    {visibleMessages.map((message) => (
                      <MessageScrollerItem
                        key={message.id}
                        messageId={message.id}
                        scrollAnchor={message.role === "user"}
                      >
                        <MessageBubble message={message} onAction={onSend} />
                      </MessageScrollerItem>
                    ))}

                    <div className="h-1" />
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </MessageScrollerProvider>
          </div>
        )}

        {recoveryNotice}
        <Composer
          isEmpty={isEmpty}
          value={draft}
          onChange={onDraftChange}
          onSend={() => onSend()}
          isStreaming={isStreaming}
          onStop={onStop}
          stopLabel={stopLabel}
          model={model}
          onModelChange={onModelChange}
          reasoningEffort={reasoningEffort}
          onReasoningEffortChange={onReasoningEffortChange}
          focusSignal={focusSignal}
        />

        {isEmpty && aguiSource !== "trace" && (
          <div className="mx-auto flex w-full max-w-2xl flex-wrap gap-2 px-4 pt-3 sm:px-6 sm:pt-4">
            {suggestionPrompts.map((prompt) => (
              <Button key={prompt} variant="outline" size="sm" onClick={() => onSend(prompt)} className="h-auto min-h-11 justify-start whitespace-normal rounded-full bg-transparent px-3.5 py-2 text-left text-xs font-normal text-muted-foreground hover:bg-muted hover:text-foreground">
                {prompt}
              </Button>
            ))}
          </div>
        )}
        {isEmpty && usingMockProvider && (
          <div className="mx-auto flex w-full max-w-2xl flex-wrap gap-x-4 px-4 pt-2 text-xs text-muted-foreground sm:px-6">
            <button type="button" onClick={() => onSend(SHOWCASE_PROMPT)} className="inline-flex min-h-11 items-center rounded-sm text-left underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {SHOWCASE_ENTRY.title}
            </button>
            <a
              href="/?demo=fixtures"
              onClick={(event) => {
                if (!draft.trim() || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                event.preventDefault()
                onOpenLegacyDemo(event.currentTarget.href)
              }}
              className="inline-flex min-h-11 items-center rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">查看旧版互动示例</a>
          </div>
        )}
        {isEmpty && <div aria-hidden="true" className="min-h-6 flex-[1_1_0px] sm:min-h-10" />}
      </div>
    </section>
  )
}
