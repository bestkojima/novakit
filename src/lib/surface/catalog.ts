import { MathStep, MathVector } from "@/components/surface/math-blocks"
import { Badge, Button, Column, Note, Panel, Row, Text } from "@/components/surface/primitives"
import { createCatalog } from "./registry"

/**
 * 应用级 catalog：新增组件只改这一行。
 * 同一份清单会被三种出口复用 —— 渲染、A2UI catalog、OpenUI 提示词。
 */
export const appCatalog = createCatalog(
  "novakit",
  [Column, Row, Panel, Text, Note, Badge, Button, MathVector, MathStep],
  "1.0.0"
)
