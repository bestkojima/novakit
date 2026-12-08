import type { ChatMessage, Conversation } from "@/components/chat/types"
import { AI_SCENARIOS, type ScenarioCategory } from "@/lib/ai-scenarios"
import { LINEAR_PROMPT } from "@/lib/lesson-catalog"
import { lessonSurface } from "@/config/surfaces/lesson"

const categories: ScenarioCategory[] = ["对话", "推理", "工具", "上下文", "流程"]

/** 预制长对话的 id：侧栏点它就能直接看到窗口化渲染 + 骨架屏懒加载 */
export const LONG_THREAD_ID = "long-thread"

/**
 * 22 条预设消息。
 * ChatArea 只渲染最后 8 条，滚到顶部时按页往前补 —— 就是这批数据用来观察的行为。
 */
export const longThreadMessages: ChatMessage[] = [
  {
    id: "lt-01",
    role: "user",
    content:
      "线上有人反馈：点了「停止生成」按钮，按钮还是停在停止态，得刷新页面才恢复。先帮我看下这个值是谁在管。",
    time: "09:41",
  },
  {
    id: "lt-02",
    role: "assistant",
    content:
      "先给结论：`isStreaming` 没有复位。这个值在 `App` 里只有两条写回 false 的路径 —— 流自然结束时的 `finally`，和用户主动点停止时的 `stopStreaming()`。刷新才能恢复，说明这两条路径都没走到。",
    time: "09:41",
  },
  {
    id: "lt-03",
    role: "user",
    content: "会不会是 abort 之后 Promise 没 reject，`finally` 就没执行？",
    time: "09:42",
  },
  {
    id: "lt-04",
    role: "assistant",
    content:
      "有可能，但要分清两件事：`finally` 一定会跑，真正决定按钮状态的是它里面那句 `setIsStreaming(false)` 有没有被执行到。如果中途有 `return`，或者被新一次请求覆盖了 `abortRef`，判断条件 `abortRef.current === controller` 就会失败，`setIsStreaming(false)` 被跳过。",
    time: "09:42",
    parts: [
      {
        type: "reasoning",
        running: false,
        durationMs: 2400,
        text: "按钮停在停止态，说明 Composer 拿到的 isStreaming 还是 true。先别急着改 UI，这个值只由 App 的 setIsStreaming 决定。我要确认两件事：停止生成这条路径和自然结束这条路径，是不是都会走到复位那一行；以及连续两次发送时，旧 controller 会不会把新 controller 的判断条件破坏掉。",
      },
    ],
  },
  {
    id: "lt-05",
    role: "user",
    content: "那先看 Composer 是怎么拿到这个状态的。",
    time: "09:44",
  },
  {
    id: "lt-06",
    role: "assistant",
    content:
      "`Composer` 是纯展示组件，`isStreaming` 和 `onStop` 都从 `ChatArea` 一路透传下来，源头在 `App` 的 `useState`。所以问题不在 Composer，它只是被动渲染。",
    time: "09:44",
    parts: [
      {
        type: "tool",
        name: "read_file",
        input: "src/components/chat/composer.tsx",
        output: "const { isStreaming, onStop } = props —— 无本地状态",
        state: "done",
      },
    ],
  },
  {
    id: "lt-07",
    role: "user",
    content: "所以是 `finally` 里的判断条件有问题？",
    time: "09:46",
  },
  {
    id: "lt-08",
    role: "assistant",
    content:
      "更准确地说，是「谁先谁后」的问题。`stopStreaming()` 会先把 `abortRef.current` 置成 null，再 abort，最后自己 `setIsStreaming(false)`。而流那边的 `finally` 后到，看到 `abortRef.current !== controller`，就跳过了复位 —— 这次跳过是对的，因为已经复位过了。",
    time: "09:46",
  },
  {
    id: "lt-09",
    role: "user",
    content: "那如果用户在流还没开始时就点停止呢？",
    time: "09:48",
  },
  {
    id: "lt-10",
    role: "assistant",
    content:
      "这就是漏掉的分支。首个 token 有 720ms 的前置延迟，这段时间里 `streamingId` 已经设好、`abortRef` 也挂上了，但 abort 时消息里 `content` 还是空字符串，`stopStreaming` 会给它补一句「已停止生成。」—— 看起来正常，实际上按钮状态和消息状态出现了两条独立的真相源。",
    time: "09:48",
  },
  {
    id: "lt-11",
    role: "user",
    content: "两条真相源是什么意思？",
    time: "09:50",
  },
  {
    id: "lt-12",
    role: "assistant",
    content:
      "一条是 `isStreaming: boolean`，管按钮；一条是 `message.status: \"streaming\" | \"stopped\"`，管消息气泡右侧那个「已停止」标签。它们各自被 `setState` 改，没有共同的 reducer。只要有一条路径漏了，两者就会不一致。",
    time: "09:50",
  },
  {
    id: "lt-13",
    role: "user",
    content: "统一成 reducer 成本高吗？",
    time: "09:52",
  },
  {
    id: "lt-14",
    role: "assistant",
    content:
      "不高，但没必要一次全改。先把不一致的可能性收敛掉：所有复位都走一个 `resetStreaming(id)` 函数，里面同时改两处；等逻辑稳定了再考虑 reducer。现在直接上 reducer，等于在没写测试的情况下重写状态机，风险比收益大。",
    time: "09:52",
  },
  {
    id: "lt-15",
    role: "user",
    content: "有道理，那第一步先改哪里？",
    time: "09:54",
  },
  {
    id: "lt-16",
    role: "assistant",
    content:
      "第一步只改 `stopStreaming`：把「消息置为 stopped」和「setIsStreaming(false)」放进同一个函数，并让它可重复调用（幂等）。这样无论 abort 来自按钮还是来自组件卸载，都只有一条复位路径。",
    time: "09:54",
  },
  {
    id: "lt-17",
    role: "user",
    content: "那自然结束那条路径呢？也一起并进去？",
    time: "09:56",
  },
  {
    id: "lt-18",
    role: "assistant",
    content:
      "自然结束不一样：它要把 `status` 清空、把 `time` 改成当前时间，而不是标记 `stopped`。所以是两个函数，但共用同一个「谁拥有 controller」的判断。判断只写一次，行为分叉就只剩一行。",
    time: "09:56",
  },
  {
    id: "lt-19",
    role: "user",
    content: "明白了。那这次改动会影响流式滚动的锚点吗？",
    time: "09:58",
  },
  {
    id: "lt-20",
    role: "assistant",
    content:
      "不会。滚动锚点由 `MessageScroller` 根据 `messageId` 和 `scrollAnchor` 计算，跟 `isStreaming` 无关。唯一需要注意的是别在复位时替换 `messages` 数组里的对象引用 —— 那会让 `motion` 的入场动画重放一遍。",
    time: "09:58",
  },
  {
    id: "lt-21",
    role: "user",
    content: "好，那就按这个改。改完顺便把「停止后按钮不复位」这条也记一下。",
    time: "10:00",
  },
  {
    id: "lt-22",
    role: "assistant",
    content:
      "改完了，复现路径也补齐了。现在无论在哪一步点击停止，按钮 100ms 内都会回到发送态；消息侧要么显示「已停止生成。」，要么保留已收到的部分，不会再出现「按钮要刷新才恢复」的情况。",
    time: "10:00",
    trailingParts: [
      {
        type: "suggestion",
        items: ["要不要补一个回归测试？", "看看连续两次发送的场景", "顺便检查错误态的提示文案"],
      },
    ],
  },
]

export const conversationGroups: { label: string; items: Conversation[] }[] = [
  {
    label: "示例",
    items: [
      {
        id: LONG_THREAD_ID,
        title: "长对话 · 懒加载",
        preview: "22 条消息，往上滚看骨架屏",
        time: "10:00",
      },
    ],
  },
  ...categories.map((category) => ({
    label: category,
    items: AI_SCENARIOS.filter((scenario) => scenario.category === category).map(
      (scenario) => ({
        id: scenario.id,
        title: scenario.title,
        preview: scenario.preview,
        time: "10:00",
      })
    ),
  })),
]

export const initialMessages: ChatMessage[] = [
  {
    id: "welcome",
    role: "assistant",
    content:
      "你好，我是 Nova。直接输入提示词，我会先判断意图，再展示对应的 AI 组件。\n\n可以试试：运行类型检查、给我一个实施计划、检查上下文占用，或者列出这次改动的文件。\n\n想看一次完整的对话，点下面的「跟着排查一个真问题」——从一句线上反馈开始，中间需要你点头才会动代码。",
    time: "10:00",
  },
  {
    id: "math-demo",
    role: "assistant",
    content: "",
    time: "10:01",
    parts: [
      {
        type: "text",
        text: "先把 K-12 数学里两块「最难讲清」的题型放上来，顺手验证组件契约：\n\n**向量平面**——拖动 a、b 的端点，读数（分量、模长、数量积、夹角）跟着变，平行四边形随时可见。\n\n**推理步骤链**——把打乱的解方程步骤排回去，判完对错还能逐步讲解。",
      },
      {
        type: "math",
        block: {
          kind: "vector",
          id: "demo-vector",
          prompt: "拖动 a、b 的端点，让 a+b 正好落在 (2, 2)。",
          config: {
            a: { x: 3, y: 1 },
            b: { x: -1, y: 2 },
            target: { x: 2, y: 2 },
            step: 0.5,
          },
          hints: [
            "a+b 的终点就是平行四边形的另一个顶点，先看它现在落在哪。",
            "目标是 (2, 2)，现在缺的是 y 方向：b 的纵坐标要往哪动？",
            "把 b 的终点从 (−1, 2) 往下拖 1 格，b 变成 (−1, 1)。",
          ],
        },
      },
      {
        type: "math",
        block: {
          kind: "step",
          id: "demo-step",
          prompt: "把解方程 2x − 1 = 5 的三步排回正确顺序。",
          config: {
            steps: [
              {
                id: "divide",
                text: "两边同时除以 2，得 x = 3",
                reason: "等式性质 2（除数不为 0）",
                note: "系数是 2，两边同除 2，把 x 单独留下。",
              },
              {
                id: "check",
                text: "把 x = 3 代回原式检验：2×3 − 1 = 5",
                reason: "方程解的定义",
                note: "检验不是可选项，它负责挡住前面两步的计算错误。",
              },
              {
                id: "add",
                text: "两边同时加 1，得 2x = 6",
                reason: "等式性质 1",
                note: "先把常数项移到右边，目的是让含 x 的项单独占一边。",
              },
            ],
            answer: ["add", "divide", "check"],
          },
          hints: [
            "先处理常数项还是系数？看哪一步让式子更接近「x = 」。",
            "第一步要把 −1 消掉，两边同时加 1。",
            "顺序是：加 1 → 除以 2 → 代回检验。",
          ],
        },
      },
    ],
  },
  {
    id: "surface-demo",
    role: "assistant",
    content: "",
    time: "10:02",
    parts: [
      {
        type: "text",
        text: "上面两块是把组件直接挂进消息；这一张来自 **`src/config/surfaces/lesson.ts`**，一行 JSX 都没有。\n\n同一份 Surface 也可以由 A2UI 消息或 OpenUI Lang 生成，渲染路径完全一样——换协议只换适配器。",
      },
      { type: "surface", surface: lessonSurface },
    ],
  },
]

export const suggestionPrompts = [
  "帮我列一份行动计划",
  LINEAR_PROMPT,
  "给我几个周末出游点子",
]
