"use client"

import { cjk } from "@streamdown/cjk"
import { createMathPlugin } from "@streamdown/math"
import { Streamdown, type PluginConfig } from "streamdown"

import { MarkdownCodeBlock } from "@/components/markdown-code-block"
import { SUPPORTED_CODE_LANGUAGES } from "@/lib/highlighter"
import { cn } from "@/lib/utils"

/** 行内 `$...$` 默认关闭，而模型正文几乎只用行内公式 */
const mathPlugin = createMathPlugin({ singleDollarTextMath: true })

/** 模块级常量：内联对象会让 Streamdown 每次渲染都重建插件表 */
const plugins: PluginConfig = {
  cjk,
  math: mathPlugin,
  renderers: [
    { language: SUPPORTED_CODE_LANGUAGES, component: MarkdownCodeBlock },
  ],
}

/**
 * 单行 `$$...$$` 会被 remark-math 当成行内公式（不居中、不放大）。
 * 展开成块级写法才能走 display 排版；代码围栏内原样保留。
 */
function expandSingleLineMath(source: string): string {
  let fence: string | null = null

  return source
    .split("\n")
    .map((line) => {
      const fenceMark = /^\s*(`{3,}|~{3,})/.exec(line)
      if (fenceMark) {
        if (fence === null) fence = fenceMark[1][0]
        else if (fenceMark[1][0] === fence) fence = null
        return line
      }
      if (fence) return line

      const single = /^\s*\$\$(?!\$)(.+?)(?<!\$)\$\$\s*$/.exec(line)
      return single ? `$$\n${single[1]}\n$$` : line
    })
    .join("\n")
}

export function Markdown({
  children,
  className,
}: {
  children: string
  className?: string
}) {
  return (
    <Streamdown
      plugins={plugins}
      // 关闭流式补全：它按非 CJK 规则判断 `**` 是否闭合，
      // 遇到 `**“引号”**` 会误判为未闭合并补一个 `**`，与 cjk 插件的解析冲突。
      parseIncompleteMarkdown={false}
      className={cn(
        // 代码块与行内代码的底色由 Streamdown 自带，这里再覆盖会形成套娃底色
        "max-w-none text-sm leading-6 [&_a]:underline [&_a]:underline-offset-4 [&_h1]:mb-3 [&_h1]:mt-4 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mb-2 [&_h3]:mt-3 [&_h3]:text-sm [&_h3]:font-semibold [&_li]:my-1 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-3 [&_p]:last:mb-0 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-5",
        className
      )}
    >
      {expandSingleLineMath(children)}
    </Streamdown>
  )
}
