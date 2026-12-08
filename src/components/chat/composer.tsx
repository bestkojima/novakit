import { useEffect, useRef } from "react"
import {
  ArrowUp,
  Brain,
  Check,
  ChevronDown,
  Sparkles,
  Square,
} from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import {
  CHAT_MODELS,
  REASONING_EFFORTS,
  getChatModelName,
  getReasoningEffortName,
  type ChatModelId,
  type ReasoningEffortOption,
} from "@/lib/models"

type ComposerProps = {
  isEmpty: boolean
  value: string
  onChange: (value: string) => void
  onSend: () => void
  isStreaming: boolean
  onStop: () => void
  stopLabel?: string
  model: ChatModelId
  onModelChange: (model: ChatModelId) => void
  reasoningEffort: ReasoningEffortOption
  onReasoningEffortChange: (effort: ReasoningEffortOption) => void
  focusSignal: number
}

export function Composer({
  isEmpty,
  value,
  onChange,
  onSend,
  isStreaming,
  onStop,
  stopLabel = "停止",
  model,
  onModelChange,
  reasoningEffort,
  onReasoningEffortChange,
  focusSignal,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const element = textareaRef.current
    if (!element) return

    element.style.height = "0px"
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`
  }, [value])

  useEffect(() => {
    if (focusSignal === 0) return

    const timer = window.setTimeout(() => {
      textareaRef.current?.focus()
    }, 60)

    return () => window.clearTimeout(timer)
  }, [focusSignal])

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault()
      onSend()
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSend()
  }

  return (
    <div className={`shrink-0 px-4 sm:px-6 ${isEmpty ? "" : "bg-background pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:pt-3"}`}>
      <div className="mx-auto w-full max-w-2xl">
        <form onSubmit={handleSubmit}>
          <InputGroup className="h-auto flex-col items-stretch rounded-[1.375rem] border-border bg-card p-1.5 shadow-sm transition-shadow focus-within:border-ring/60 focus-within:shadow-md">
            <InputGroupTextarea
              ref={textareaRef}
              rows={1}
              value={value}
              onChange={(event) => onChange(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="给 Nova 发消息..."
              aria-label="消息输入框"
              className="max-h-40 min-h-[54px] px-3 py-3 text-base leading-6"
            />

            <InputGroupAddon
              align="block-end"
              className="justify-between pb-1"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-1">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <InputGroupButton
                      size="xs"
                      variant="ghost"
                      className="gap-1.5 text-[11px] text-muted-foreground"
                    >
                      <Sparkles className="size-3.5" />
                      {getChatModelName(model)}
                      <ChevronDown className="size-3" />
                    </InputGroupButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    side="top"
                    className="w-56"
                  >
                    <DropdownMenuLabel>当前模型</DropdownMenuLabel>
                    {CHAT_MODELS.map((item) => (
                      <DropdownMenuItem
                        key={item.id}
                        onClick={() => onModelChange(item.id)}
                      >
                        <span className="flex size-4 items-center justify-center">
                          {model === item.id ? (
                            <Check className="size-3.5" />
                          ) : null}
                        </span>
                        <span className="flex flex-col">
                          <span>{item.name}</span>
                          <span className="text-[10px] text-muted-foreground">
                            {item.description}
                          </span>
                        </span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <InputGroupButton
                      size="xs"
                      variant="ghost"
                      className="gap-1.5 text-[11px] text-muted-foreground"
                      aria-label="思考强度"
                    >
                      <Brain className="size-3.5" />
                      {getReasoningEffortName(reasoningEffort)}
                      <ChevronDown className="size-3" />
                    </InputGroupButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    side="top"
                    className="w-56"
                  >
                    <DropdownMenuLabel>思考强度</DropdownMenuLabel>
                    {REASONING_EFFORTS.map((item) => (
                      <DropdownMenuItem
                        key={item.id}
                        onClick={() => onReasoningEffortChange(item.id)}
                      >
                        <span className="flex size-4 items-center justify-center">
                          {reasoningEffort === item.id ? (
                            <Check className="size-3.5" />
                          ) : null}
                        </span>
                        <span className="flex flex-col">
                          <span>{item.name}</span>
                          <span className="text-[10px] text-muted-foreground">
                            {item.description}
                          </span>
                        </span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {isStreaming ? (
                  <InputGroupButton
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="min-h-10 gap-1.5 px-3"
                    onClick={onStop}
                  >
                    <Square className="size-3 fill-current" />
                    {stopLabel}
                  </InputGroupButton>
                ) : (
                  <InputGroupButton
                    type="submit"
                    size="icon-sm"
                    disabled={!value.trim()}
                    aria-label="发送消息"
                    className="size-11 rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
                  >
                    <ArrowUp className="size-4" />
                  </InputGroupButton>
                )}
              </div>
            </InputGroupAddon>
          </InputGroup>
        </form>

        <p className={`${isEmpty ? "sr-only" : "mt-2 text-center text-[10px] leading-4 text-muted-foreground"}`}>
          Nova 可能会出错，请核对重要信息。
          <span className="hidden sm:inline"><span className="mx-1 text-border">·</span>Shift + Enter 换行</span>
        </p>
      </div>
    </div>
  )
}
