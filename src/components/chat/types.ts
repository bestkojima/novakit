import type { AiPart } from "@/lib/ai-types"

export type ChatRole = "assistant" | "user"

export type ChatMessage = {
  id: string
  role: ChatRole
  content: string
  time: string
  status?: "streaming" | "stopped" | "unconfirmed" | "failed"
  parts?: AiPart[]
  /** 正文之后才出现的 part，例如回答末尾的 follow-up 建议。 */
  trailingParts?: AiPart[]
}

export type Conversation = {
  id: string
  title: string
  preview: string
  time: string
  unread?: number
}
