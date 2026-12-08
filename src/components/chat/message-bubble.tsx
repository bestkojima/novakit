import { useState } from "react"
import { motion } from "motion/react"
import {
  Check,
  Copy,
  MoreHorizontal,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react"

import { AiPartView } from "@/components/ai/ai-part-view"
import { Markdown } from "@/components/markdown"
import { Badge } from "@/components/ui/badge"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import {
  Message,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import type { ChatMessage } from "@/components/chat/types"

type MessageBubbleProps = {
  message: ChatMessage
  onAction?: (text: string) => void
}

function TypingDots() {
  return (
    <span className="flex h-6 items-center gap-1" aria-label="Nova 正在输入">
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          className="size-1.5 animate-bounce rounded-full bg-muted-foreground/60"
          style={{ animationDelay: `${index * 120}ms` }}
        />
      ))}
    </span>
  )
}

export function MessageBubble({ message, onAction }: MessageBubbleProps) {
  const [copied, setCopied] = useState(false)
  const isAssistant = message.role === "assistant"
  const isStreaming = message.status === "streaming"
  const hasParts = Boolean(message.parts?.length)
  const copyText = [
    message.content,
    ...(message.parts ?? [])
      .filter((part) => part.type === "text")
      .map((part) => part.text),
  ]
    .filter(Boolean)
    .join("\n\n")

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(copyText)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  const actions = (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground hover:text-foreground"
            onClick={handleCopy}
            aria-label="复制消息"
          >
            {copied ? <Check /> : <Copy />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{copied ? "已复制" : "复制"}</TooltipContent>
      </Tooltip>

      {isAssistant ? (
        <>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground hover:text-foreground"
                aria-label="有帮助"
              >
                <ThumbsUp />
              </Button>
            </TooltipTrigger>
            <TooltipContent>有帮助</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground hover:text-foreground"
                aria-label="没帮助"
              >
                <ThumbsDown />
              </Button>
            </TooltipTrigger>
            <TooltipContent>没帮助</TooltipContent>
          </Tooltip>
        </>
      ) : null}

      <Button
        variant="ghost"
        size="icon-xs"
        className="text-muted-foreground hover:text-foreground"
        aria-label="更多消息操作"
      >
        <MoreHorizontal />
      </Button>
    </>
  )

  const meta = (
    <div className="flex shrink-0 items-center gap-1.5">
      <span className="tabular-nums">{message.time}</span>
      {message.status === "stopped" ? (
        <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
          已停止
        </Badge>
      ) : null}
    </div>
  )

  const hoverActions = (
    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100">
      {actions}
    </div>
  )

  if (isAssistant) {
    return (
      <motion.div
        className="group"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: "easeOut" }}
      >
        <Message>
          <MessageContent className="gap-2">
            {hasParts
              ? message.parts?.map((part, index) => (
                  <AiPartView
                    key={`${message.id}-${part.type}-${index}`}
                    part={part}
                    onAction={onAction}
                  />
                ))
              : null}

            {message.content ? (
              <div className="text-sm leading-6">
                <Markdown>{message.content}</Markdown>
                {isStreaming ? (
                  <span className="ml-0.5 inline-block h-4 w-[2px] animate-pulse bg-foreground/70 align-middle" />
                ) : null}
              </div>
            ) : !hasParts ? (
              <TypingDots />
            ) : null}

            {message.trailingParts?.map((part, index) => (
              <div key={`${message.id}-tail-${index}`} className="pt-1">
                <AiPartView part={part} onAction={onAction} />
              </div>
            ))}

            <MessageFooter className="gap-1.5 px-0">
              {meta}
              {hoverActions}
            </MessageFooter>
          </MessageContent>
        </Message>
      </motion.div>
    )
  }

  return (
    <motion.div
      className="group"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: "easeOut" }}
    >
      <Message align="end">
        <MessageContent>
          <Bubble align="end" variant="muted">
            <BubbleContent>
              <p className="whitespace-pre-wrap break-words">{message.content}</p>
            </BubbleContent>
          </Bubble>
          <MessageFooter className="gap-1.5 px-0">
            {hoverActions}
            {meta}
          </MessageFooter>
        </MessageContent>
      </Message>
    </motion.div>
  )
}
