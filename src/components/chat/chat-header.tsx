import {
  Briefcase,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Sun,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { providerLabel, usingMockProvider } from "@/lib/provider"
import { shortcutModifier } from "@/lib/hotkeys"
import { cn } from "@/lib/utils"

type ChatHeaderProps = {
  title: string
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

export function ChatHeader({
  title,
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
}: ChatHeaderProps) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/65 bg-background px-3 md:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <Button
          variant="ghost"
          size="icon-sm"
          className={usesDrawerSidebar ? "size-11" : "hidden"}
          onClick={onOpenSidebar}
          aria-label="打开会话列表"
        >
          <Menu />
        </Button>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className={usesDrawerSidebar ? "hidden" : "text-muted-foreground"}
              onClick={onToggleSidebar}
              aria-label={isSidebarCollapsed ? "展开侧栏" : "收起侧栏"}
              aria-expanded={!isSidebarCollapsed}
            >
              {isSidebarCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {isSidebarCollapsed ? "展开侧栏" : "收起侧栏"} · {shortcutModifier}B
          </TooltipContent>
        </Tooltip>

        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold tracking-tight">{title}</h1>
          <p className="truncate text-[11px] text-muted-foreground">
            {usingMockProvider ? "本地演示 · 未连接模型" : providerLabel}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button asChild variant="ghost" size="icon-sm" className="text-muted-foreground">
              <a href="/workbench/" aria-label="打开任务工作台"><Briefcase /></a>
            </Button>
          </TooltipTrigger>
          <TooltipContent>任务工作台</TooltipContent>
        </Tooltip>
        {onToggleBoard && <Button variant="outline" size="sm" onClick={onToggleBoard} aria-expanded={showBoard}>
          {showBoard ? "收起互动板" : "并排练习"}
        </Button>}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-11 text-muted-foreground sm:size-9"
              onClick={onToggleTheme}
              aria-label="切换主题"
            >
              {theme === "dark" ? <Sun /> : <Moon />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {theme === "dark" ? "切换到浅色" : "切换到深色"}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className={cn(
                "size-11 text-muted-foreground sm:size-9",
                !isDetailsCollapsed && "bg-accent text-accent-foreground"
              )}
              onClick={onToggleDetails}
              aria-label={isDetailsCollapsed ? "展开会话详情" : "收起会话详情"}
              aria-expanded={!isDetailsCollapsed}
            >
              {isDetailsCollapsed ? <PanelRightOpen /> : <PanelRightClose />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {isDetailsCollapsed ? "展开会话详情" : "收起会话详情"} · {shortcutModifier}I
          </TooltipContent>
        </Tooltip>

      </div>
    </header>
  )
}
