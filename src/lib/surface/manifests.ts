import type { ComponentManifest } from "./types"

/**
 * 组件清单的**唯一声明处**，不 import React。
 *
 * 为什么单独一层：
 * - 服务端/脚本要读它（导出 A2UI catalog、生成 OpenUI 提示词），不该拖进 React；
 * - 渲染层只做「清单 + render」的绑定，schema 不重复写第二遍。
 */

const POINT: ComponentManifest["props"][string] = {
  type: "object",
  properties: {
    x: { type: "number", required: true },
    y: { type: "number", required: true },
  },
}

const STRING_ARRAY: ComponentManifest["props"][string] = {
  type: "array",
  items: { type: "string" },
}

const GAP_VALUES = ["none", "sm", "md", "lg"]

export const MANIFESTS = {
  Column: {
    type: "Column",
    description: "纵向堆叠子组件",
    category: "layout",
    positional: ["children", "gap"],
    props: {
      children: { type: "children", required: true, description: "子组件 id 列表" },
      gap: { type: "string", enum: GAP_VALUES, default: "md" },
    },
  },
  Row: {
    type: "Row",
    description: "横向排列子组件，自动换行",
    category: "layout",
    positional: ["children", "gap"],
    props: {
      children: { type: "children", required: true, description: "子组件 id 列表" },
      gap: { type: "string", enum: GAP_VALUES, default: "sm" },
    },
  },
  Panel: {
    type: "Panel",
    description: "带标题的卡片容器",
    category: "layout",
    positional: ["children", "title", "description"],
    props: {
      children: { type: "children", description: "子组件 id 列表" },
      title: { type: "string", description: "卡片标题" },
      description: { type: "string", description: "标题下的一行说明" },
    },
  },
  Text: {
    type: "Text",
    description: "一段文字，可用 tone 区分主次",
    category: "content",
    positional: ["text", "tone", "size"],
    props: {
      text: { type: "string", required: true, description: "正文，可含换行" },
      tone: { type: "string", enum: ["default", "muted", "accent"], default: "default" },
      size: { type: "string", enum: ["sm", "md", "lg"], default: "md" },
    },
  },
  Note: {
    type: "Note",
    description: "浅色提示块，通常放一句提示或结论",
    category: "content",
    positional: ["text", "strong"],
    props: {
      text: { type: "string", required: true, description: "提示文字" },
      strong: { type: "boolean", default: false },
    },
  },
  Badge: {
    type: "Badge",
    description: "小标签，用来标注学段、题型或状态",
    category: "content",
    positional: ["label", "variant"],
    props: {
      label: { type: "string", required: true, description: "标签文字" },
      variant: {
        type: "string",
        enum: ["default", "secondary", "outline", "destructive"],
        default: "outline",
      },
    },
  },
  Button: {
    type: "Button",
    description: "按钮，点击后把 action 回传给 agent",
    category: "input",
    positional: ["label", "action", "variant"],
    props: {
      label: { type: "string", required: true, description: "按钮文字" },
      action: {
        type: "action",
        required: true,
        description: '动作名与上下文，例如 { name: "next", context: { step: 2 } }',
      },
      variant: {
        type: "string",
        enum: ["default", "secondary", "outline", "ghost"],
        default: "outline",
      },
    },
  },
  MathVector: {
    type: "MathVector",
    description: "向量/复平面：拖端点改向量，可给目标点让学生凑 a+b",
    category: "math",
    positional: ["prompt", "config", "hints"],
    props: {
      prompt: { type: "string", required: true, description: "题干" },
      config: {
        type: "object",
        required: true,
        description: "图形参数：a、b 起点向量，可选 target / step / range / readout",
        properties: {
          a: { ...POINT, required: true },
          b: { ...POINT, required: true },
          target: POINT,
          step: { type: "number" },
          range: { type: "number" },
          tolerance: { type: "number" },
          readout: STRING_ARRAY,
        },
      },
      hints: { ...STRING_ARRAY, description: "三级提示，点一次露一条" },
      blockId: { type: "string", description: "回传时的题目 id，缺省用节点 id" },
    },
  },
  MathStep: {
    type: "MathStep",
    description: "推理步骤链：把打乱的步骤排回正确顺序，可逐步讲解",
    category: "math",
    positional: ["prompt", "config", "hints"],
    props: {
      prompt: { type: "string", required: true, description: "题干" },
      config: {
        type: "object",
        required: true,
        description: "steps 是打乱后的步骤，answer 是正确顺序的 id 列表",
        properties: {
          steps: {
            type: "array",
            required: true,
            items: {
              type: "object",
              properties: {
                id: { type: "string", required: true },
                text: { type: "string", required: true },
                reason: { type: "string", required: true },
                note: { type: "string" },
              },
            },
          },
          answer: { ...STRING_ARRAY, required: true },
          showReasons: { type: "boolean" },
        },
      },
      hints: { ...STRING_ARRAY, description: "三级提示，点一次露一条" },
      blockId: { type: "string", description: "回传时的题目 id，缺省用节点 id" },
    },
  },
} satisfies Record<string, ComponentManifest>

export const MANIFEST_LIST: ComponentManifest[] = Object.values(MANIFESTS)
