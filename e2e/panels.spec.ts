import { expect, test, type Page } from "@playwright/test"

const MOD = process.platform === "darwin" ? "Meta" : "Control"

function panelWidths(page: Page): Promise<number[]> {
  return page
    .locator("[data-panel]")
    .evaluateAll((nodes) =>
      nodes.map((node) => Math.round(node.getBoundingClientRect().width))
    )
}

const detailsToggle = (page: Page) =>
  page
    .locator(
      'button[aria-label="收起会话详情"], button[aria-label="展开会话详情"]'
    )
    .first()

const sidebarToggle = (page: Page) =>
  page
    .locator('button[aria-label="收起侧栏"], button[aria-label="展开侧栏"]')
    .first()

async function drag(
  page: Page,
  index: number,
  offsetX: number,
  offsetY = 320
): Promise<void> {
  const handle = page
    .locator("[data-panel-resize-handle-id], [data-separator]")
    .nth(index)
  const box = await handle.boundingBox()
  expect(box, "resize handle 应可见").not.toBeNull()
  if (!box) return

  const startX = box.x + box.width / 2
  const startY = box.y + Math.min(offsetY, box.height / 2)
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + offsetX, startY, { steps: 16 })
  await page.mouse.up()
}

test.beforeEach(async ({ page }) => {
  await page.goto("/")
  await expect(page.locator("[data-panel]")).toHaveCount(3)
  await page.waitForTimeout(300)
})

test("初始状态：三栏且详情默认收起", async ({ page }) => {
  const widths = await panelWidths(page)
  expect(widths).toHaveLength(3)
  expect(widths[0]).toBeGreaterThan(200)
  expect(widths[2]).toBe(0)
  await expect(detailsToggle(page)).toHaveAttribute("aria-expanded", "false")
  await expect(sidebarToggle(page)).toHaveAttribute("aria-expanded", "true")
})

test("头部按钮展开 / 收起详情面板", async ({ page }) => {
  await detailsToggle(page).click()
  await expect(detailsToggle(page)).toHaveAttribute("aria-expanded", "true")
  await expect
    .poll(async () => (await panelWidths(page))[2])
    .toBeGreaterThanOrEqual(280)

  await detailsToggle(page).click()
  await expect(detailsToggle(page)).toHaveAttribute("aria-expanded", "false")
  await expect.poll(async () => (await panelWidths(page))[2]).toBe(0)
})

test("快捷键切换侧栏与详情", async ({ page }) => {
  await page.keyboard.press(`${MOD}+i`)
  await expect(detailsToggle(page)).toHaveAttribute("aria-expanded", "true")
  await page.keyboard.press(`${MOD}+i`)
  await expect(detailsToggle(page)).toHaveAttribute("aria-expanded", "false")

  await page.keyboard.press(`${MOD}+b`)
  await expect(sidebarToggle(page)).toHaveAttribute("aria-expanded", "false")
  await expect.poll(async () => (await panelWidths(page))[0]).toBe(0)
  await page.keyboard.press(`${MOD}+b`)
  await expect
    .poll(async () => (await panelWidths(page))[0])
    .toBeGreaterThan(200)
})

test("详情面板内的关闭按钮生效", async ({ page }) => {
  await detailsToggle(page).click()
  await expect(detailsToggle(page)).toHaveAttribute("aria-expanded", "true")

  await page.getByRole("button", { name: "收起详情" }).click()
  await expect(detailsToggle(page)).toHaveAttribute("aria-expanded", "false")
  await expect.poll(async () => (await panelWidths(page))[2]).toBe(0)
})

test("拖动分隔条折叠 / 展开", async ({ page }) => {
  await detailsToggle(page).click()
  await expect.poll(async () => (await panelWidths(page))[2]).toBeGreaterThan(0)

  await drag(page, 1, 320)
  await expect.poll(async () => (await panelWidths(page))[2]).toBe(0)
  await expect(detailsToggle(page)).toHaveAttribute("aria-expanded", "false")

  // 详情收起后再次向左拖动同一分隔条，应重新展开
  await drag(page, 1, -320)
  await expect.poll(async () => (await panelWidths(page))[2]).toBeGreaterThan(0)
  await expect(detailsToggle(page)).toHaveAttribute("aria-expanded", "true")

  // 左侧分隔条向左越过阈值折叠侧栏
  await drag(page, 0, -320)
  await expect.poll(async () => (await panelWidths(page))[0]).toBe(0)
  await expect(sidebarToggle(page)).toHaveAttribute("aria-expanded", "false")

  await sidebarToggle(page).click()
  await expect
    .poll(async () => (await panelWidths(page))[0])
    .toBeGreaterThan(200)
})

test("折叠不卸载内容：Tab 选择在收起后保留", async ({ page }) => {
  await detailsToggle(page).click()
  await page.getByRole("tab", { name: "设置" }).click()
  await expect(page.getByText("自动生成标题")).toBeVisible()

  await detailsToggle(page).click()
  await expect.poll(async () => (await panelWidths(page))[2]).toBe(0)

  await detailsToggle(page).click()
  await expect(page.getByText("自动生成标题")).toBeVisible()
})

test("详情内容区可独立滚动", async ({ page }) => {
  // 视口压低，让详情内容超过可视高度
  await page.setViewportSize({ width: 1440, height: 560 })
  await detailsToggle(page).click()

  const viewport = page
    .locator('[data-panel]')
    .nth(2)
    .locator('[data-slot="scroll-area-viewport"]')
  await expect(viewport).toBeVisible()

  await expect
    .poll(() =>
      viewport.evaluate((node) => node.scrollHeight - node.clientHeight)
    )
    .toBeGreaterThan(0)

  await viewport.evaluate((node) => {
    node.scrollTop = 240
  })
  await expect
    .poll(async () => viewport.evaluate((node) => node.scrollTop))
    .toBeGreaterThan(0)

  // 内部滚动不应把整页带走
  expect(await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0)).toBe(0)
})

for (const width of [960, 1000, 1280, 1440]) {
  test(`${width}px 桌面宽度下三栏可同时展开`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.waitForTimeout(300)

    await detailsToggle(page).click()
    await expect(detailsToggle(page)).toHaveAttribute("aria-expanded", "true")

    const widths = await panelWidths(page)
    expect(widths[0]).toBeGreaterThanOrEqual(240)
    expect(widths[1]).toBeGreaterThanOrEqual(360)
    expect(widths[2]).toBeGreaterThanOrEqual(280)
  })
}

test("窄屏走 Sheet 抽屉", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 })
  await expect(page.locator("[data-panel]")).toHaveCount(0)

  await detailsToggle(page).click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toBeHidden()

  await page.getByRole("button", { name: "打开会话列表" }).click()
  await expect(page.getByRole("dialog")).toBeVisible()
})

test("切换面板无控制台报错", async ({ page }) => {
  const errors: string[] = []
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text())
  })
  page.on("pageerror", (err) => errors.push(err.message))

  await detailsToggle(page).click()
  await page.waitForTimeout(300)
  await page.keyboard.press(`${MOD}+b`)
  await page.waitForTimeout(300)
  await page.keyboard.press(`${MOD}+b`)
  await page.keyboard.press(`${MOD}+i`)
  await page.waitForTimeout(400)

  expect(errors).toEqual([])
})
