import { expect, test, type Page } from "@playwright/test"

// Chỉ tạo kế hoạch mới cho bài thử, không sửa kế hoạch trong lịch sử.
const input = { W: 1500, order: { S: 2 }, pieces: [
  { size: "S", id: "R1", quantity: 2, vertices: [[0, 0], [600, 0], [600, 300], [0, 300]] },
] }
const steps = (page: Page) => page.getByRole("navigation", { name: "Các bước" })
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })

async function start(page: Page) {
  await page.goto("/#giac")
  await page.getByLabel("File đơn hàng").setInputFiles({
    name: "R1.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(input)),
  })
  await expect(page.getByText("Mã hàng R1", { exact: true })).toBeVisible()
  await page.getByLabel("Bộ tối đa / sơ đồ").fill("1")
  await button(page, "1 phút").click()
  await button(page, "Lập kế hoạch cắt").click()
  await expect(page.locator(".editor-sheet [data-item]")).toHaveCount(2, { timeout: 40_000 })
  const stop = button(page, "Dừng, giữ kết quả")
  if (await stop.isVisible()) await stop.click()
  await expect(button(page, "Giác tự động")).toBeEnabled({ timeout: 25_000 })
}

async function checkScreen(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  expect(await page.locator(".masthead a, .masthead button, .workbench button, .workbench label, .workbench h2, .workbench strong").evaluateAll(nodes =>
    nodes.filter(n => n.clientWidth && (n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1))
      .map(n => n.textContent))).toEqual([])
  await test.info().attach(name, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" })
}

for (const width of [390, 1440]) test(`bàn giác, so sánh, chi phí và lịch sử ở ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 })
  await start(page)
  const nav = steps(page)
  await expect(nav.getByRole("link")).toHaveText(["Danh sách đơn hàng", "Đơn, rập, vải", "Giác sơ đồ", "So sánh & duyệt", "Chi phí & lợi nhuận"])
  await expect(page.getByLabel("Chỉ số sơ đồ")).toBeVisible()
  await checkScreen(page, "2D-" + width)
  await button(page, "3D").click()
  await expect(page.getByRole("complementary", { name: "Thông số 3D" })).toBeVisible()
  await checkScreen(page, "3D-" + width)
  await button(page, "2D").click()
  if (width === 390) await button(page, "Thao tác khác").click()
  await button(page, "Phím tắt").click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await page.keyboard.press("Escape")
  await nav.getByText("So sánh & duyệt").click()
  await expect(page.getByRole("link", { name: "Kết quả (JSON)" })).toBeEnabled()
  await expect(button(page, "Duyệt")).toBeEnabled()
  await checkScreen(page, "so-sanh-" + width)
  await nav.getByText("Chi phí & lợi nhuận").click()
  await expect(page.locator(".cost-summary")).toContainText("2 sản phẩm")
  await expect(page.getByRole("slider")).toHaveCount(0)
  await expect(button(page, "Tạo sơ đồ")).toHaveCount(0)
  await button(page, "USD").click()
  await expect(page.locator(".cost-gain")).toContainText("USD")
  await button(page, "Giả định").click()
  await page.getByLabel("Gia công", { exact: true }).check()
  await button(page, "Xong").click()
  await expect(page.locator(".cost-summary")).toContainText("Vải dư")
  await button(page, "Nhập thực tế").click()
  await page.getByRole("spinbutton").first().fill("2")
  await button(page, "Xong").click()
  await expect(page.getByText("Đã nhập", { exact: true })).toBeVisible()
  await checkScreen(page, "chi-phi-" + width)
  await nav.getByText("Đơn, rập, vải").click()
  await button(page, "Đặt góc từng mảnh").click()
  await expect(page.getByLabel("Góc R1")).toBeVisible()
  await checkScreen(page, "don-" + width)
  await button(page, "Giao diện tối").click()
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark")
  await nav.getByText("Danh sách đơn hàng").click()
  await expect(nav.locator("[aria-current]")).toHaveCount(1)
  await button(page, "Các sơ đồ của mã R1").click()
  await button(page, "Mở sơ đồ R1 SD-01").click()
  await expect(page).toHaveURL(/#giac\/[a-f0-9]{16}-1$/)
  await button(page, "Lịch sử đơn hàng").click()
  await expect(page.getByText("Đơn trong trình duyệt này")).toBeVisible()
  await expect(page.getByRole("article").first()).toBeVisible()
})

test("xuất bản đã lưu sau khi chỉnh tay và giác lại phần chưa khóa", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await start(page)
  await page.getByRole("tab", { name: "Tối ưu" }).click()
  await page.getByLabel("Thời gian tối đa").fill("5")
  await page.getByLabel("Thời gian tối đa").blur()
  const paths = page.locator(".editor-sheet [data-item] > path")
  await paths.first().click()
  await paths.first().click({ modifiers: ["Shift"] })
  await page.keyboard.press("ArrowRight")
  const check = page.waitForRequest(r => r.url().endsWith("/check") && r.postDataJSON().placements.some((p: { locked: boolean }) => p.locked))
  await paths.first().click({ modifiers: ["Shift"] })
  await page.keyboard.press("l")
  const locked = (await check).postDataJSON().placements.find((p: { locked: boolean }) => p.locked)
  expect(locked).toBeDefined()
  for (const stage of ["manual", "renest"]) {
    if (stage === "renest") {
      const ready = page.waitForResponse(r => r.url().endsWith("/check"))
      await button(page, "Giác lại phần chưa khóa").click()
      expect((await (await ready).json()).ok).toBe(true)
    }
    await button(page, "Xuất tệp").click()
    await expect(page.getByText("Lưu bản chỉnh trước")).toHaveCount(2)
    await page.keyboard.press("Escape")
    const saved = page.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith("/markers/1"))
    await button(page, "Lưu bản chỉnh tay").click()
    const response = await saved
    expect(response.ok()).toBe(true)
    expect((await response.json()).markers[0].placements).toContainEqual(locked)
    await button(page, "Xuất tệp").click()
    const download = page.waitForEvent("download")
    await page.getByRole("link", { name: "Kết quả (JSON)" }).click()
    await test.info().attach(stage + ".json", { path: await (await download).path(), contentType: "application/json" })
    await page.keyboard.press("Escape")
  }
  await test.info().attach("order.json", { body: JSON.stringify(input), contentType: "application/json" })
})

test("landing page hiện đầu tiên, địa chỉ có # vào thẳng dashboard", async ({ page }) => {
  await page.goto("/")
  await expect(page).toHaveURL(/\/gioi-thieu\/index\.html$/)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Xếp rập quần khít hơn, cắt ít vải hơn")
  await page.getByRole("banner").getByRole("link", { name: "Mở dashboard" }).click()
  await expect(page).toHaveURL(/:5174\/#giac\/danh-sach$/)
  await expect(page.getByRole("link", { name: "Danh sách đơn hàng" })).toHaveAttribute("aria-current", "page")
  await page.goBack()
  await expect(page).toHaveURL(/\/gioi-thieu\/index\.html$/)
  await page.goto("/#giac")
  await expect(button(page, "Lập kế hoạch cắt")).toBeVisible()
})
