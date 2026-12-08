import type { ComponentType } from "react"
import {
  Download,
  Link2,
  Settings2,
  Sparkles,
  Trash2,
  X,
} from "lucide-react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { shortcutModifier } from "@/lib/hotkeys"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetContent } from "@/components/ui/sheet"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

type ConversationDetailsProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  model: string
  messageCount: number
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/60 px-2 py-2.5">
      <p className="text-sm font-semibold tracking-tight">{value}</p>
      <p className="mt-0.5 text-[10px] text-muted-foreground">{label}</p>
    </div>
  )
}

type ParticipantRowProps = {
  initials: string
  name: string
  meta: string
  badge: string
  assistant?: boolean
}

function ParticipantRow({
  initials,
  name,
  meta,
  badge,
  assistant,
}: ParticipantRowProps) {
  return (
    <div className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/50">
      <Avatar className="size-8 border">
        <AvatarFallback
          className={
            assistant
              ? "bg-accent text-accent-foreground"
              : "bg-secondary text-secondary-foreground"
          }
        >
          {initials}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium">{name}</p>
        <p className="truncate text-[10px] text-muted-foreground">{meta}</p>
      </div>
      <Badge variant={assistant ? "subtle" : "outline"}>{badge}</Badge>
    </div>
  )
}

type ActionRowProps = {
  icon: ComponentType<{ className?: string }>
  label: string
  description: string
  destructive?: boolean
}

function ActionRow({
  icon: Icon,
  label,
  description,
  destructive,
}: ActionRowProps) {
  return (
    <button
      type="button"
      className="flex w-full items-center gap-3 rounded-lg border border-transparent px-2 py-2.5 text-left transition-colors hover:border-border hover:bg-muted/50"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="size-3.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={
            destructive
              ? "block text-xs font-medium text-destructive"
              : "block text-xs font-medium"
          }
        >
          {label}
        </span>
        <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
          {description}
        </span>
      </span>
      <span className="text-[10px] text-muted-foreground">→</span>
    </button>
  )
}

function SettingRow({
  label,
  description,
  value,
}: {
  label: string
  description: string
  value: string
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card px-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium">{label}</p>
        <p className="mt-0.5 text-[10px] leading-4 text-muted-foreground">
          {description}
        </p>
      </div>
      <Badge variant="secondary" className="shrink-0 font-normal">
        {value}
      </Badge>
    </div>
  )
}

/**
 * 详情内容本体。桌面端放进 ResizablePanel，移动端包进 Sheet —— 共用同一份。
 */
export function ConversationDetailsContent({
  title,
  model,
  messageCount,
  onClose,
}: Omit<ConversationDetailsProps, "open" | "onOpenChange"> & {
  onClose?: () => void
}) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <header className="border-b p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Badge variant="subtle">会话</Badge>
            <Badge variant="outline" className="font-normal">
              进行中
            </Badge>
          </div>
          {onClose ? (
            <Button
              variant="ghost"
              size="icon"
              className="-mr-1 -mt-1 size-7 shrink-0 text-muted-foreground"
              onClick={onClose}
              aria-label="收起详情"
              title={`收起详情 · ${shortcutModifier}I`}
            >
              <X className="size-4" />
            </Button>
          ) : null}
        </div>
        <h2 className="mt-2 text-lg font-semibold leading-6 tracking-tight">
          {title}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          查看上下文、参与者与快捷操作。
        </p>
      </header>

      <Tabs
        defaultValue="overview"
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        <div className="px-6 pt-4">
          <TabsList>
            <TabsTrigger value="overview">
              <Settings2 className="size-3.5" />
              概览
            </TabsTrigger>
            <TabsTrigger value="settings">设置</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent
          value="overview"
          className="mt-4 min-h-0 flex-1 overflow-hidden"
        >
          <ScrollArea className="h-full">
            <div className="space-y-6 px-6 pb-6">
              <div className="rounded-xl border bg-card p-4 shadow-sm">
                <div className="flex items-start gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                    <Sparkles className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold tracking-tight">
                      {title}
                    </p>
                    <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                      由 {model} 提供支持 · 最近更新 14:34
                    </p>
                  </div>
                </div>

                <Separator className="my-4" />

                <div className="grid grid-cols-3 gap-2">
                  <Stat label="消息" value={`${messageCount}`} />
                  <Stat label="上下文" value="1.2k" />
                  <Stat label="创建" value="14:32" />
                </div>
              </div>

              <section>
                <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  参与者
                </h3>
                <div className="space-y-1">
                  <ParticipantRow
                    initials="N"
                    name="Nova"
                    meta="AI 助手 · 在线"
                    badge="AI"
                    assistant
                  />
                  <ParticipantRow
                    initials="LY"
                    name="Lin Yu"
                    meta="你 · 工作区所有者"
                    badge="你"
                  />
                </div>
              </section>

              <section>
                <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  上下文标签
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {["shadcn/ui", "Resizable", "Sheet", "设计评审"].map(
                    (tag) => (
                      <Badge
                        key={tag}
                        variant="outline"
                        className="font-normal"
                      >
                        {tag}
                      </Badge>
                    )
                  )}
                </div>
              </section>

              <section>
                <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  快捷操作
                </h3>
                <div className="space-y-0.5">
                  <ActionRow
                    icon={Download}
                    label="导出对话"
                    description="Markdown / JSON"
                  />
                  <ActionRow
                    icon={Link2}
                    label="分享链接"
                    description="7 天后自动失效"
                  />
                  <ActionRow
                    icon={Trash2}
                    label="清空对话"
                    description="此操作不可撤销"
                    destructive
                  />
                </div>
              </section>
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent
          value="settings"
          className="mt-4 min-h-0 flex-1 overflow-hidden"
        >
          <ScrollArea className="h-full">
            <div className="space-y-2 px-6 pb-6">
              <SettingRow
                label="自动生成标题"
                description="根据首条消息生成会话名称"
                value="开启"
              />
              <SettingRow
                label="流式输出"
                description="逐字显示模型的回复内容"
                value="开启"
              />
              <SettingRow
                label="上下文记忆"
                description="允许 Nova 引用本会话历史"
                value="12 条"
              />
              <SettingRow
                label="分享权限"
                description="仅工作区成员可查看"
                value="团队"
              />
            </div>
          </ScrollArea>
        </TabsContent>
      </Tabs>
    </div>
  )
}

/**
 * 移动端：详情放进右侧 Sheet 抽屉，复用同一份内容。
 */
export function ConversationDetails({
  open,
  onOpenChange,
  title,
  model,
  messageCount,
}: ConversationDetailsProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-[400px]">
        <ConversationDetailsContent
          title={title}
          model={model}
          messageCount={messageCount}
        />
      </SheetContent>
    </Sheet>
  )
}
