import {
  CodeBlockContainer,
  CodeBlockCopyButton,
  CodeBlockDownloadButton,
  CodeBlockHeader,
  type CustomRendererProps,
} from "streamdown"

import { useHighlightedCode } from "@/hooks/use-highlighted-code"

/**
 * Markdown 里所有代码块的唯一渲染入口。
 *
 * 外壳（语言标签、复制按钮、content-visibility）沿用 Streamdown 的官方子组件，
 * 保证和无语言代码块视觉一致；token 由自建 shiki 产出，
 * 流式过程中只对新增的整行做增量 tokenize（grammarState 续接）。
 */
export function MarkdownCodeBlock({
  code,
  language,
  isIncomplete,
}: CustomRendererProps) {
  const lines = useHighlightedCode(code, language)

  return (
    <CodeBlockContainer
      language={language}
      isIncomplete={isIncomplete}
      data-markdown-code-block="custom"
    >
      <CodeBlockHeader language={language} />
      <div className="pointer-events-none absolute top-2 right-2 z-10 flex items-center">
        <div className="pointer-events-auto flex shrink-0 items-center gap-2 rounded-md border border-sidebar bg-sidebar/80 px-1.5 py-1 supports-[backdrop-filter]:bg-sidebar/70 supports-[backdrop-filter]:backdrop-blur">
          <CodeBlockDownloadButton code={code} language={language} />
          <CodeBlockCopyButton code={code} />
        </div>
      </div>
      <div
        className={`language-${language} overflow-y-auto overflow-x-auto rounded-md border border-border bg-background p-4 text-sm`}
        data-language={language}
        data-streamdown="code-block-body"
      >
        <pre className="font-mono">
          <code>
            {lines.map((line, index) => (
              <span key={index} className="flex min-h-6 leading-6">
                <span className="mr-4 w-6 shrink-0 select-none text-right text-muted-foreground/40">
                  {index + 1}
                </span>
                <span className="min-w-0 whitespace-pre">
                  {Array.isArray(line) ? line : (line ?? " ")}
                </span>
              </span>
            ))}
          </code>
        </pre>
      </div>
    </CodeBlockContainer>
  )
}
