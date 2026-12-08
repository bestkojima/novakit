import * as React from "react"
import {
  ArrowUp,
  ArrowUpRight,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleX,
  Clock3,
  FileCode2,
  FilePlus2,
  FileText,
  FileX2,
  FlaskConical,
  Folder,
  FolderOpen,
  GitBranch,
  Globe,
  ListChecks,
  ListTodo,
  Loader2,
  Plus,
  Route,
  Search,
  SquareTerminal,
  Wrench,
  XCircle,
} from "lucide-react"

import { cn } from "@/lib/utils"
import type { AiPart, TaskStatus } from "@/lib/ai-types"
import {
  Attachment,
  AttachmentContent,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment"
import { Button } from "@/components/ui/button"
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@/components/ui/code-block"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item"
import { Marker, MarkerContent } from "@/components/ui/marker"
import { Progress } from "@/components/ui/progress"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import { useHighlightedCode } from "@/hooks/use-highlighted-code"

type Part<T extends AiPart["type"]> = Extract<AiPart, { type: T }>

function traceStatus(
  status: TaskStatus
): "error" | "running" | "pending" | undefined {
  if (status === "error") return "error"
  if (status === "running") return "running"
  if (status === "pending") return "pending"
  return undefined
}

function stepIcon(status: TaskStatus) {
  if (status === "done") return <CheckCircle2 />
  if (status === "error") return <CircleX />
  if (status === "running") return <Loader2 className="animate-spin" />
  return <Circle />
}

/* -------------------------------------------------------------------------- */
/* Prompt Input                                                               */
/* -------------------------------------------------------------------------- */

export function PromptInputDemo({ part }: { part: Part<"prompt-input"> }) {
  return (
    <form onSubmit={(event) => event.preventDefault()} className="w-full">
      <InputGroup>
        {part.attachments.length > 0 && (
          <div className="flex w-full flex-wrap justify-start gap-1.5 px-3 pt-3">
            {part.attachments.map((attachment) => (
              <Attachment
                key={attachment}
                size="xs"
                state="done"
                className="min-w-0"
              >
                <AttachmentMedia>
                  <FileText />
                </AttachmentMedia>
                <AttachmentContent>
                  <AttachmentTitle>{attachment}</AttachmentTitle>
                </AttachmentContent>
              </Attachment>
            ))}
          </div>
        )}
        <InputGroupTextarea className="p-3" placeholder={part.placeholder} />
        <InputGroupAddon align="block-end">
          <InputGroupButton
            variant="outline"
            size="icon-sm"
            className="rounded-full"
            aria-label="添加附件"
          >
            <Plus />
          </InputGroupButton>
          <InputGroupButton
            type="submit"
            variant="default"
            size="icon-sm"
            className="ml-auto rounded-full"
            aria-label="发送"
          >
            <ArrowUp />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}

/* -------------------------------------------------------------------------- */
/* Suggestion                                                                 */
/* -------------------------------------------------------------------------- */

export function SuggestionList({
  items,
  onSelect,
  className,
}: {
  items: string[]
  onSelect?: (suggestion: string) => void
  className?: string
}) {
  return (
    <div
      className={cn(
        "flex gap-2 overflow-x-auto overscroll-x-contain",
        "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className
      )}
    >
      {items.map((suggestion) => (
        <Button
          key={suggestion}
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={() => onSelect?.(suggestion)}
        >
          {suggestion}
        </Button>
      ))}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Model Selector                                                             */
/* -------------------------------------------------------------------------- */

export function ModelSelector({ part }: { part: Part<"model-selector"> }) {
  const [model, setModel] = React.useState(part.selected)
  const current = part.options.find((option) => option.name === model)

  return (
    <div className="w-full">
      <InputGroup>
        <InputGroupTextarea
          className="p-3"
          placeholder="Ask the agent to change your code..."
          readOnly
        />
        <InputGroupAddon align="block-end">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <InputGroupButton variant="ghost" size="sm">
                <span className="font-medium">{model}</span>
                <ChevronDown className="opacity-60" />
              </InputGroupButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" className="w-56">
              <DropdownMenuRadioGroup value={model} onValueChange={setModel}>
                {part.options.map((option) => (
                  <DropdownMenuRadioItem
                    key={option.name}
                    value={option.name}
                    className="flex-col items-start gap-0.5"
                  >
                    <span className="font-medium">{option.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {option.description}
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="ml-auto flex items-center gap-1.5">
            <InputGroupText className="hidden sm:inline">
              {current?.description}
            </InputGroupText>
            <InputGroupButton
              type="submit"
              variant="default"
              size="icon-sm"
              className="rounded-full"
              aria-label="发送"
            >
              <ArrowUp />
            </InputGroupButton>
          </div>
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Reasoning                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * 思考耗时的展示文案。
 * durationMs 缺失时退回兜底文案，避免真实后端还没接上时出现 "Thought for 0.0s"。
 */
function formatThoughtDuration(durationMs?: number) {
  if (!durationMs || durationMs <= 0) return "Thought for a few seconds"

  const seconds = durationMs / 1000
  if (seconds < 10) return `Thought for ${seconds.toFixed(1)}s`
  if (seconds < 60) return `Thought for ${Math.round(seconds)}s`

  return `Thought for ${Math.round(seconds / 60)}m`
}

export function Reasoning({ part }: { part: Part<"reasoning"> }) {
  if (!part.text) {
    return (
      <Trace>
        <TraceLine status={part.running ? "running" : undefined}>
          <TraceIcon>
            <Brain />
          </TraceIcon>
          <TraceTitle>Thinking…</TraceTitle>
        </TraceLine>
      </Trace>
    )
  }

  return (
    <Trace>
      <TraceCollapsible defaultOpen={part.running === true}>
        <TraceCollapsibleTrigger>
          <TraceLine status={part.running ? "running" : undefined}>
            <TraceIcon>
              <Brain />
            </TraceIcon>
            <TraceTitle>
              {formatThoughtDuration(part.durationMs)}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <p className="whitespace-pre-wrap">{part.text}</p>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

/* -------------------------------------------------------------------------- */
/* Chain of Thought                                                           */
/* -------------------------------------------------------------------------- */

export function ChainOfThought({ part }: { part: Part<"chain-of-thought"> }) {
  return (
    <Trace>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <ListChecks />
            </TraceIcon>
            <TraceTitle>
              Researched {part.steps.length}{" "}
              {part.steps.length === 1 ? "step" : "steps"}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            {part.steps.map((step) => (
              <TraceLine key={step.title}>
                <TraceIcon>
                  <Search />
                </TraceIcon>
                <TraceTitle>{step.title}</TraceTitle>
                <TraceDescription className="shrink truncate">
                  {step.detail}
                </TraceDescription>
              </TraceLine>
            ))}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

/* -------------------------------------------------------------------------- */
/* Context                                                                    */
/* -------------------------------------------------------------------------- */

export function Context({ part }: { part: Part<"context"> }) {
  const used = part.items.reduce((sum, item) => sum + item.tokens, 0)
  const percent = part.total > 0 ? Math.round((used / part.total) * 100) : 0

  return (
    <HoverCard openDelay={10} closeDelay={100}>
      <HoverCardTrigger asChild>
        <Button variant="outline" size="sm" className="w-fit">
          {percent}% context
        </Button>
      </HoverCardTrigger>
      <HoverCardContent className="flex w-64 flex-col gap-3">
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="font-medium">Context</span>
          <span className="text-muted-foreground">
            {used.toLocaleString()} / {part.total.toLocaleString()}
          </span>
        </div>
        <Progress value={percent} aria-label="Context used" />
        <dl className="flex flex-col gap-1.5 text-xs">
          {part.items.map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between gap-3"
            >
              <dt className="text-muted-foreground">{item.label}</dt>
              <dd className="tabular-nums text-muted-foreground">
                {item.tokens.toLocaleString()}
              </dd>
            </div>
          ))}
        </dl>
      </HoverCardContent>
    </HoverCard>
  )
}

/* -------------------------------------------------------------------------- */
/* Plan / Task                                                                */
/* -------------------------------------------------------------------------- */

function StepTrace({ items }: { items: Part<"plan">["items"] }) {
  return (
    <Trace>
      {items.map((item) => (
        <TraceLine key={item.title} status={traceStatus(item.status)}>
          <TraceIcon>{stepIcon(item.status)}</TraceIcon>
          <TraceTitle>{item.title}</TraceTitle>
        </TraceLine>
      ))}
    </Trace>
  )
}

export function Plan({ part }: { part: Part<"plan"> }) {
  const done = part.items.filter((item) => item.status === "done").length
  const running = part.items.some((item) => item.status === "running")

  return (
    <Trace>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status={running ? "running" : undefined}>
            <TraceIcon>
              <Route />
            </TraceIcon>
            <TraceTitle>Plan</TraceTitle>
            <TraceDescription>
              {done} of {part.items.length} done
            </TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <StepTrace items={part.items} />
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

export function Task({ part }: { part: Part<"task"> }) {
  const done = part.items.filter((item) => item.status === "done").length
  const running = part.items.some((item) => item.status === "running")

  return (
    <Trace>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status={running ? "running" : undefined}>
            <TraceIcon>
              <ListTodo />
            </TraceIcon>
            <TraceTitle>Task</TraceTitle>
            <TraceDescription>
              {done} of {part.items.length} done
            </TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <StepTrace items={part.items} />
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

/* -------------------------------------------------------------------------- */
/* Tool                                                                       */
/* -------------------------------------------------------------------------- */

export function Tool({ part }: { part: Part<"tool"> }) {
  const failed = part.state === "error"
  const interrupted = part.state === "interrupted"
  const label =
    failed ? "Failed to run" : interrupted ? "Interrupted" :
      part.state === "running" ? "Running" : "Ran"
  const code = part.output ?? part.input
  // 只有数据里声明了 language 才高亮；没声明时 loadHighlighter 返回 null，自动退回纯文本
  const lines = useHighlightedCode(code, part.language ?? "")

  return (
    <Trace>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status={part.state === "interrupted" ? "pending" : traceStatus(part.state)}>
            <TraceIcon>
              <Wrench />
            </TraceIcon>
            <TraceTitle>{label} {part.name}</TraceTitle>
            <TraceDescription className="shrink truncate">
              {part.input.replace(/\s+/g, " ").trim()}
            </TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <CodeBlock size="sm">
            {part.language ? (
              <CodeBlockHeader>
                <CodeBlockTitle className="font-mono text-xs">
                  {part.language}
                </CodeBlockTitle>
                <CodeBlockActions>
                  <CodeBlockCopyButton value={code} />
                </CodeBlockActions>
              </CodeBlockHeader>
            ) : null}
            <CodeBlockContent wrap className="max-h-64">
              {part.language
                ? lines.map((line, index) => (
                    <span key={index} className="block">
                      {line}
                    </span>
                  ))
                : code}
            </CodeBlockContent>
          </CodeBlock>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

/* -------------------------------------------------------------------------- */
/* Terminal                                                                   */
/* -------------------------------------------------------------------------- */

export function Terminal({ part }: { part: Part<"terminal"> }) {
  const failed = part.state === "error"
  // 终端输出用 ansi：把颜色转义码还原成实际颜色，没有转义码时就是纯文本
  const lines = useHighlightedCode(part.output, "ansi")

  return (
    <Trace>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status={failed ? "error" : undefined}>
            <TraceIcon>
              <SquareTerminal />
            </TraceIcon>
            <TraceTitle>
              {failed
                ? `${part.command} exited with code 1`
                : `Ran ${part.command}`}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <CodeBlock size="sm">
            <CodeBlockContent wrap className="max-h-64">
              {lines.map((line, index) => (
                <span key={index} className="block">
                  {line}
                </span>
              ))}
            </CodeBlockContent>
          </CodeBlock>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

/* -------------------------------------------------------------------------- */
/* Stack Trace                                                                */
/* -------------------------------------------------------------------------- */

export function StackTrace({ part }: { part: Part<"stack-trace"> }) {
  return (
    <Trace>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status="error">
            <TraceIcon>
              <CircleX />
            </TraceIcon>
            <TraceTitle>Failed: {part.error}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <div className="flex flex-col gap-2 rounded-md bg-muted p-3 font-mono text-xs">
            <p className="text-destructive">{part.error}</p>
            <ol>
              {part.frames.map((frame) => (
                <li
                  key={`${frame.file}:${frame.line}`}
                  className="text-foreground"
                >
                  at {frame.fn} ({frame.file}:{frame.line})
                </li>
              ))}
            </ol>
          </div>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

/* -------------------------------------------------------------------------- */
/* Test Results                                                               */
/* -------------------------------------------------------------------------- */

export function TestResults({ part }: { part: Part<"test-results"> }) {
  const failed = part.tests.filter((test) => test.status === "failed").length

  return (
    <Trace>
      <TraceCollapsible defaultOpen={failed > 0}>
        <TraceCollapsibleTrigger>
          <TraceLine status={failed > 0 ? "error" : undefined}>
            <TraceIcon>
              <FlaskConical />
            </TraceIcon>
            <TraceTitle>
              Ran {part.tests.length} tests
              {failed > 0 ? `, ${failed} failed` : ""}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            {part.tests.map((test) =>
              test.status === "passed" ? (
                <TraceLine key={test.name}>
                  <TraceIcon>
                    <CheckCircle2 />
                  </TraceIcon>
                  <TraceTitle>{test.name}</TraceTitle>
                </TraceLine>
              ) : (
                <TraceCollapsible key={test.name}>
                  <TraceCollapsibleTrigger>
                    <TraceLine status="error">
                      <TraceIcon>
                        <XCircle />
                      </TraceIcon>
                      <TraceTitle>{test.name}</TraceTitle>
                    </TraceLine>
                  </TraceCollapsibleTrigger>
                  <TraceCollapsibleContent>
                    <CodeBlock size="sm">
                      <CodeBlockContent wrap className="max-h-64">
                        {test.message ?? "Test failed"}
                      </CodeBlockContent>
                    </CodeBlock>
                  </TraceCollapsibleContent>
                </TraceCollapsible>
              )
            )}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

/* -------------------------------------------------------------------------- */
/* Subagent                                                                   */
/* -------------------------------------------------------------------------- */

export function Subagent({ part }: { part: Part<"subagent"> }) {
  const running = part.status === "running"

  return (
    <Trace>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status={running ? "running" : undefined}>
            <TraceIcon>
              {running ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
            </TraceIcon>
            <TraceTitle>Ran the {part.name} agent</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="flex flex-col gap-3">
          <Trace>
            <TraceLine>
              <TraceIcon>
                <GitBranch />
              </TraceIcon>
              <TraceTitle>{part.task}</TraceTitle>
            </TraceLine>
          </Trace>
          {part.result ? (
            <p className="text-sm text-muted-foreground">{part.result}</p>
          ) : null}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

/* -------------------------------------------------------------------------- */
/* Sources                                                                    */
/* -------------------------------------------------------------------------- */

export function Sources({ part }: { part: Part<"sources"> }) {
  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <Globe />
            </TraceIcon>
            <TraceTitle>
              Used {part.items.length}{" "}
              {part.items.length === 1 ? "source" : "sources"}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            {part.items.map((source) => (
              <a
                key={source.title}
                href={source.url}
                target="_blank"
                rel="noreferrer"
                className="block"
              >
                <TraceLine>
                  <TraceIcon>
                    <Globe />
                  </TraceIcon>
                  <TraceTitle>{source.title}</TraceTitle>
                  {source.description ? (
                    <TraceDescription className="shrink truncate">
                      {source.description}
                    </TraceDescription>
                  ) : null}
                  <ArrowUpRight className="size-4 shrink-0" />
                </TraceLine>
              </a>
            ))}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

/* -------------------------------------------------------------------------- */
/* Inline Citation                                                            */
/* -------------------------------------------------------------------------- */

export function InlineCitation({
  part,
}: {
  part: Part<"inline-citation">
}) {
  return (
    <p className="text-sm leading-6">
      {part.text}{" "}
      {part.citations.map((citation) => (
        <HoverCard key={citation.label} openDelay={10} closeDelay={100}>
          <HoverCardTrigger asChild>
            <Button
              variant="secondary"
              size="xs"
              className="mx-0.5 align-baseline"
            >
              {citation.label}
            </Button>
          </HoverCardTrigger>
          <HoverCardContent className="flex w-64 flex-col gap-2">
            <span className="text-sm font-medium">{citation.source}</span>
            <span className="text-xs text-muted-foreground">
              引用 {citation.label}
            </span>
          </HoverCardContent>
        </HoverCard>
      ))}
    </p>
  )
}

/* -------------------------------------------------------------------------- */
/* File Tree                                                                  */
/* -------------------------------------------------------------------------- */

type FileTreeNode = {
  name: string
  path: string
  type: "folder" | "file"
  status?: "added" | "modified" | "deleted"
  children: FileTreeNode[]
}

function buildFileTree(files: Part<"file-tree">["files"]): FileTreeNode[] {
  const root: FileTreeNode[] = []

  for (const file of files) {
    const segments = file.path.split("/")
    let level = root

    segments.forEach((segment, index) => {
      const isFile = index === segments.length - 1
      const path = segments.slice(0, index + 1).join("/")
      const type = isFile ? "file" : "folder"
      let node = level.find(
        (candidate) => candidate.name === segment && candidate.type === type
      )

      if (!node) {
        node = {
          name: segment,
          path,
          type,
          status: isFile ? file.status : undefined,
          children: [],
        }
        level.push(node)
      }

      if (!isFile) level = node.children
    })
  }

  const sort = (nodes: FileTreeNode[]): FileTreeNode[] => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === "folder" ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    nodes.forEach((node) => sort(node.children))
    return nodes
  }

  return sort(root)
}

const fileStatusBadge: Record<
  NonNullable<FileTreeNode["status"]>,
  { label: string; className: string }
> = {
  added: { label: "A", className: "text-accent-foreground" },
  modified: { label: "M", className: "text-muted-foreground" },
  deleted: { label: "D", className: "text-destructive" },
}

function FileTreeIcon({ status }: { status?: FileTreeNode["status"] }) {
  if (status === "added") return <FilePlus2 />
  if (status === "deleted") return <FileX2 />
  if (status === "modified") return <FileCode2 />
  return <FileText />
}

function FileTreeFile({ node }: { node: FileTreeNode }) {
  const badge = node.status ? fileStatusBadge[node.status] : undefined

  return (
    <Button variant="ghost" size="sm" className="w-full justify-start gap-2">
      <FileTreeIcon status={node.status} />
      <span className="truncate">{node.name}</span>
      {badge ? (
        <span className={cn("ml-auto text-xs", badge.className)}>
          {badge.label}
        </span>
      ) : null}
    </Button>
  )
}

function FileTreeFolder({ node }: { node: FileTreeNode }) {
  const [open, setOpen] = React.useState(true)

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <Button variant="ghost" size="sm" className="w-full justify-start gap-2">
          <ChevronRight
            className={cn("size-4 transition-transform", open && "rotate-90")}
          />
          {open ? <FolderOpen /> : <Folder />}
          <span className="truncate">{node.name}</span>
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-col gap-0.5 pl-4">
          {node.children.map((child) =>
            child.type === "folder" ? (
              <FileTreeFolder key={child.path} node={child} />
            ) : (
              <FileTreeFile key={child.path} node={child} />
            )
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function FileTree({ part }: { part: Part<"file-tree"> }) {
  const nodes = React.useMemo(() => buildFileTree(part.files), [part.files])

  return (
    <div className="flex w-full flex-col gap-0.5">
      {nodes.map((node) =>
        node.type === "folder" ? (
          <FileTreeFolder key={node.path} node={node} />
        ) : (
          <FileTreeFile key={node.path} node={node} />
        )
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Queue                                                                      */
/* -------------------------------------------------------------------------- */

export function Queue({ part }: { part: Part<"queue"> }) {
  return (
    <Trace>
      {part.groups.map((group, index) => {
        const done = group.items.every((item) => item.status === "done")

        return (
          <TraceCollapsible key={group.title} defaultOpen={index === 0}>
            <TraceCollapsibleTrigger>
              <TraceLine>
                <TraceIcon>{done ? <ListChecks /> : <ListTodo />}</TraceIcon>
                <TraceTitle>{group.title}</TraceTitle>
                <TraceDescription>{group.items.length}</TraceDescription>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent>
              <StepTrace items={group.items} />
            </TraceCollapsibleContent>
          </TraceCollapsible>
        )
      })}
    </Trace>
  )
}

/* -------------------------------------------------------------------------- */
/* Checkpoint                                                                 */
/* -------------------------------------------------------------------------- */

export function Checkpoint({ part }: { part: Part<"checkpoint"> }) {
  return (
    <Marker variant="separator">
      <MarkerContent className="inline-flex flex-wrap items-center gap-2">
        <span className="font-medium text-foreground">{part.title}</span>
        <span className="text-muted-foreground">{part.description}</span>
        <span className="inline-flex items-center gap-1 text-muted-foreground/70">
          <Clock3 className="size-3.5" />
          {part.time}
        </span>
      </MarkerContent>
    </Marker>
  )
}

/* -------------------------------------------------------------------------- */
/* Confirmation                                                               */
/* -------------------------------------------------------------------------- */

export function Confirmation({
  part,
  onDecide,
}: {
  part: Part<"confirmation">
  onDecide?: (decision: "approved" | "denied") => void
}) {
  const [decision, setDecision] = React.useState<"approved" | "denied" | null>(
    null
  )

  function decide(next: "approved" | "denied") {
    setDecision(next)
    onDecide?.(next)
  }

  return (
    <Item variant="outline" size="sm">
      <ItemMedia variant="icon">
        {decision === "approved" ? (
          <CheckCircle2 />
        ) : decision === "denied" ? (
          <XCircle />
        ) : (
          <SquareTerminal />
        )}
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{part.title}</ItemTitle>
        <ItemDescription>{part.description}</ItemDescription>
        <span className="truncate font-mono text-xs text-muted-foreground">
          {part.command}
        </span>
      </ItemContent>
      <ItemActions>
        {decision ? (
          <span className="text-xs text-muted-foreground">
            {decision === "approved" ? "已批准" : "已拒绝"}
          </span>
        ) : (
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => decide("denied")}
            >
              拒绝
            </Button>
            <Button size="sm" onClick={() => decide("approved")}>
              批准
            </Button>
          </>
        )}
      </ItemActions>
    </Item>
  )
}
