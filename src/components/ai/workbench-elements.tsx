import { useState } from "react"
import type { ReactNode } from "react"
import { Check, CircleAlert, Wrench } from "lucide-react"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group"
import { Message, MessageAvatar, MessageContent, MessageHeader } from "@/components/ui/message"
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger,
  TraceDescription, TraceIcon, TraceLine, TraceTitle,
} from "@/components/ui/trace"
import { cn } from "@/lib/utils"
import "./workbench-elements.css"

/** Application-neutral text message. Tool activity and server status are composed separately. */
export function AiTextMessage({
  role, text, author, avatar, activity, children, textTestId,
}: {
  role: "user" | "assistant"
  text?: string
  author?: string
  avatar?: ReactNode
  activity?: ReactNode
  children?: ReactNode
  textTestId?: string
}) {
  const heading = author ?? (role === "user" ? "你" : "助手")
  const fromUser = role === "user"
  return (
    <Message align={fromUser ? "end" : "start"} data-ai-role={role} className="nova-ai-message" role="group" aria-label={heading}>
      {!fromUser && avatar != null && <MessageAvatar className="nova-ai-message-avatar" aria-hidden="true">{avatar}</MessageAvatar>}
      <MessageContent className="nova-ai-message-body">
        {!fromUser && <MessageHeader className="nova-ai-message-author">{heading}</MessageHeader>}
        {activity}
        {text && (fromUser ? (
          <Bubble className="nova-ai-user-bubble" align="end" variant="muted">
            <BubbleContent asChild className="nova-ai-user-copy"><p data-testid={textTestId}>{text}</p></BubbleContent>
          </Bubble>
        ) : <p className="nova-ai-assistant-copy" data-testid={textTestId}>{text}</p>)}
        {children}
      </MessageContent>
    </Message>
  )
}

export type AiToolItem = {
  id: string
  label: string
  status: "completed" | "failed"
  summary: string
}

/** Collapsed by default. Only render observed calls and their safe, public summaries. */
export function AiToolActivity({
  items, label = "工具活动", onOpen, itemTestId,
}: {
  items: readonly AiToolItem[]
  label?: string
  onOpen?: () => void
  itemTestId?: string
}) {
  const [open, setOpen] = useState(false)
  if (!items.length) return null
  return (
    <Trace className="nova-ai-tool-trace">
      <TraceCollapsible open={open} onOpenChange={(value) => {
        setOpen(value)
        if (value && onOpen) requestAnimationFrame(onOpen)
      }}>
        <TraceCollapsibleTrigger type="button" className="nova-ai-tool-toggle" aria-label={`${label} ${items.length}`}>
          <TraceLine className="nova-ai-tool-trigger-line">
            <TraceIcon><Wrench size={14} /></TraceIcon>
            <TraceTitle>{label}</TraceTitle>
            <TraceDescription className="nova-ai-tool-count">{items.length}</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="nova-ai-tool-details" role="region" aria-label={`${label}详情`}>
          <ul>
            {items.map((tool) => {
              const ok = tool.status === "completed"
              return (
                <li key={tool.id} data-testid={itemTestId}>
                  <TraceLine status={ok ? undefined : "error"} className="nova-ai-tool-row">
                    <TraceIcon>{ok ? <Check size={14} /> : <CircleAlert size={14} />}</TraceIcon>
                    <span className="nova-ai-tool-copy">
                      <TraceTitle>{tool.label}</TraceTitle>
                      {tool.summary && <small>{tool.summary}</small>}
                    </span>
                    <TraceDescription className="nova-ai-tool-state" data-tool-status={tool.status}>
                      {ok ? "已完成" : "失败"}
                    </TraceDescription>
                  </TraceLine>
                </li>
              )
            })}
          </ul>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

/** The caller owns the form, controlled inputs, delivery state, and optional actions. */
export function AiPromptInput({
  children, actions, className, actionsClassName,
}: { children: ReactNode; actions: ReactNode; className?: string; actionsClassName?: string }) {
  return (
    <InputGroup className={cn("nova-ai-prompt-input", className)}>
      {children}
      <InputGroupAddon align="block-end" className={cn("nova-ai-prompt-actions", actionsClassName)}>
        {actions}
      </InputGroupAddon>
    </InputGroup>
  )
}
