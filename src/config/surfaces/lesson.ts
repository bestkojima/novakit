import { defineSurface } from "@/lib/surface/config"

/**
 * 配置文件形态的界面：只写数据，不写 JSX。
 * 这份文件等价于一段 OpenUI Lang，也等价于三条 A2UI 消息 ——
 * 三种输入都落到同一个 Surface，渲染器只认它。
 */
export const lessonSurface = defineSurface({
  surfaceId: "lesson-vector",
  root: "lesson",
  // 文案放 dataModel：改文案不必碰结构，agent 也能只发 updateDataModel 更新它
  dataModel: {
    lesson: {
      title: "把 a + b 的终点拖到 (2, 2)",
      subtitle: "端点可以用鼠标、手指拖，也可以聚焦后用方向键微调。",
    },
  },
  nodes: [
    {
      id: "lesson",
      type: "Column",
      props: { gap: "md" },
      children: ["head", "sub", "vector", "cta"],
    },
    {
      id: "head",
      type: "Text",
      props: { text: { "@path": "/lesson/title" }, size: "lg" },
    },
    {
      id: "sub",
      type: "Text",
      props: { text: { "@path": "/lesson/subtitle" }, tone: "muted", size: "sm" },
    },
    {
      id: "vector",
      type: "MathVector",
      props: {
        prompt: "拖动 a、b 的端点，让 a+b 正好落在目标点上。",
        config: {
          a: { x: 3, y: 1 },
          b: { x: -1, y: 2 },
          target: { x: 2, y: 2 },
          step: 0.5,
        },
        hints: [
          "平行四边形随时还着，先看 a+b 现在落在哪。",
          "目标是 (2, 2)，差的是 y 方向一格。",
          "把 b 的终点从 (−1, 2) 往下拖一格。",
        ],
      },
    },
    {
      id: "cta",
      type: "Row",
      props: { gap: "sm" },
      children: ["explain", "variant"],
    },
    {
      id: "explain",
      type: "Button",
      props: {
        label: "让 agent 讲解这一步",
        action: { name: "explain", context: { blockId: "lesson-vector" } },
      },
    },
    {
      id: "variant",
      type: "Button",
      props: {
        label: "换一道同类型",
        variant: "ghost",
        action: { name: "next-variant", context: { kind: "vector" } },
      },
    },
  ],
})
