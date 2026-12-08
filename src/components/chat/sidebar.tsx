import { useMemo, useState } from "react"
import { ChevronDown, MessageSquare, Plus, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { conversationGroups } from "@/components/chat/data"
import { cn } from "@/lib/utils"

type SidebarProps = {
  activeId: string
  onSelect: (id: string) => void
  onNewChat: () => void
  mobile?: boolean
}

export function Sidebar({ activeId, onSelect, onNewChat, mobile }: SidebarProps) {
  const [query, setQuery] = useState("")
  const [showExamples, setShowExamples] = useState(false)
  const filteredGroups = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return conversationGroups
    return conversationGroups.map(group => ({
      ...group,
      items: group.items.filter(item =>
        [item.title, item.preview].some(text => text.toLowerCase().includes(keyword))),
    })).filter(group => group.items.length > 0)
  }, [query])

  return (
    <aside className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className={cn("flex items-center gap-2.5 px-5 pb-5 pt-6", mobile && "pr-12")}>
        <span className="grid size-8 shrink-0 place-items-center rounded-[0.65rem] bg-primary text-sm font-bold text-primary-foreground" aria-hidden="true">N</span>
        <p className="text-sm font-semibold tracking-tight">NovaKit</p>
      </div>
      <div className="space-y-3 px-4">
        <Button variant="outline" className="h-11 w-full justify-start gap-2 rounded-xl border-input bg-card px-3 text-foreground shadow-sm" onClick={onNewChat}>
          <Plus className="size-4" aria-hidden="true" />
          新建对话
        </Button>
        <button type="button" aria-expanded={showExamples} onClick={() => setShowExamples(open => !open)} className="flex h-11 w-full items-center justify-between rounded-lg px-2 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          示例对话
          <ChevronDown className={cn("size-4 transition-transform motion-reduce:transition-none", showExamples && "rotate-180")} aria-hidden="true" />
        </button>
      </div>
      {showExamples && (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 chat-scrollbar">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索示例" aria-label="搜索示例" className="h-10 rounded-lg border-input bg-card pl-8 text-sm shadow-none" />
          </div>
          {filteredGroups.length === 0 ? <p className="px-2 py-4 text-sm text-muted-foreground">没有匹配的示例。</p> :
            filteredGroups.map(group => <section className="mb-4" key={group.label}>
              <h2 className="mb-1 px-2 text-xs font-semibold text-muted-foreground">{group.label}</h2>
              {group.items.map(item => <button key={item.id} type="button" aria-current={item.id === activeId ? "true" : undefined} onClick={() => onSelect(item.id)} className={cn("flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", item.id === activeId ? "bg-accent text-accent-foreground" : "hover:bg-muted")}>
                <MessageSquare className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">{item.title}</span>
              </button>)}
            </section>)}
        </div>
      )}
    </aside>
  )
}
