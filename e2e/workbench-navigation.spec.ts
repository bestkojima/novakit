import { expect, test } from "@playwright/test"

test("工作台入口提供项目导航、运行区和新建项目入口", async ({ page }) => {
  await page.route("**/workbench-api/projects", (route) => route.fulfill({ json: { projects: [] } }))
  await page.goto("/workbench/")
  await expect(page.getByRole("heading", { name: "从一个任务开始" })).toBeVisible()
  await expect(page.getByRole("link", { name: "聊天" })).toHaveAttribute("href", "/")
  await page.getByRole("button", { name: "新建项目", exact: true }).first().click()
  await expect(page.getByLabel("项目名称")).toBeFocused()
})

test("切换任务后侧栏仍会更新另一个任务；刷新恢复选中项", async ({ page }) => {
  let status: "running" | "completed" = "running"
  let reads = 0
  const taskA = () => ({ id: "a", projectId: "p", title: "整理资料", status })
  const taskB = { id: "b", projectId: "p", title: "写验收清单", status: "idle" }
  await page.route("**/workbench-api/**", (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith("/projects")) return route.fulfill({ json: { projects: [{ id: "p", name: "工作项目" }] } })
    if (path.endsWith("/projects/p/tasks")) {
      reads += 1
      return route.fulfill({ json: { tasks: [taskA(), taskB] } })
    }
    if (path.endsWith("/tasks/a")) return route.fulfill({
      json: { ...taskA(), runs: [{ id: "r", prompt: "整理资料", status, steps: [], logs: [] }] },
    })
    if (path.endsWith("/tasks/b")) return route.fulfill({ json: { ...taskB, runs: [] } })
    return route.fulfill({ status: 404, json: {} })
  })
  await page.goto("/workbench/")
  const taskList = page.getByTestId("workbench-task-list")
  await expect(taskList.getByRole("button", { name: /整理资料/ })).toContainText("运行中")
  await taskList.getByRole("button", { name: /写验收清单/ }).click()
  await expect(page.getByRole("heading", { name: "写验收清单" })).toBeVisible()
  const readsBefore = reads
  status = "completed"
  await expect(taskList.getByRole("button", { name: /整理资料/ })).toContainText("已完成")
  expect(reads).toBeGreaterThan(readsBefore)
  await page.reload()
  await expect(page.getByRole("heading", { name: "写验收清单" })).toBeVisible()
  await expect(taskList.getByRole("button", { name: /写验收清单/ })).toHaveAttribute("aria-current", "true")
})
