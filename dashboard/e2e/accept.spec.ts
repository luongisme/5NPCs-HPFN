import { readFileSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"

type Contest = {
  markers: { marker_id: number; spreads: number[] }[]
  placements: { marker_id: number; set_id: number; size: string; piece_id: string; vertices: number[][] }[]
}
type Input = { W: number; order: Record<string, number>; pieces: { id: string; size: string; quantity: number; vertices: number[][] }[] }
const sample = JSON.parse(readFileSync("../data/sample/228.json", "utf8")) as Input

const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" })
const pieces = (page: Page) => page.locator(".marker-svg polygon")

test.beforeAll(async () => {
  const up = await fetch("http://127.0.0.1:8090/healthz").then((r) => r.ok, () => false)
  expect(up, "Cần chạy hpfn-web ở cổng 8090").toBe(true)
})
test.beforeEach(({ page }) => {
  page.on("pageerror", (e) => {
    throw e
  })
})

async function run(page: Page, seconds = 4) {
  await btn(page, "Nhanh 1p").click()
  await btn(page, "Chạy xếp").click()
  await expect(pieces(page).first()).toBeVisible({ timeout: 40_000 })
  await page.waitForTimeout(seconds * 1000)
  const stop = btn(page, "Dừng sớm")
  if (await stop.isVisible()) await stop.click()
  await expect(btn(page, "Chỉnh")).toBeVisible({ timeout: 25_000 })
}

/** Checks the exported file against the input without using any of the app's own code. */
function verify(out: Contest, input: Input, mode: "one" | "set" | "free", order = input.order) {
  const plies = new Map(out.markers.map((m) => [m.marker_id, m.spreads.reduce((a, b) => a + b, 0)]))
  expect(plies.size).toBe(out.markers.length)
  const sets = new Map<string, { size: string; plies: number; ids: string[]; angles: Set<number> }>()
  for (const p of out.placements) {
    const base = input.pieces.find((q) => q.size === p.size && q.id === p.piece_id)!
    expect(p.vertices.length).toBe(base.vertices.length)
    const angle = [1, -1].find((s) => {
      const t = [0, 1].map((k) => p.vertices[0][k] - s * base.vertices[0][k])
      return p.vertices.every((v, i) => [0, 1].every((k) => Math.abs(v[k] - s * base.vertices[i][k] - t[k]) <= 0.01))
    })
    expect(angle, `${p.size}/${p.piece_id} bị biến dạng`).toBeDefined()
    for (const [x, y] of p.vertices) expect(x >= -0.01 && y >= -0.01 && y <= input.W + 0.01).toBe(true)
    const key = `${p.marker_id}/${p.set_id}`
    const set = sets.get(key) ?? { size: p.size, plies: plies.get(p.marker_id)!, ids: [], angles: new Set<number>() }
    expect(p.size).toBe(set.size)
    set.ids.push(p.piece_id)
    set.angles.add(angle!)
    sets.set(key, set)
  }
  const made: Record<string, number> = {}
  for (const s of sets.values()) {
    const want = input.pieces.filter((q) => q.size === s.size).flatMap((q) => Array<string>(q.quantity).fill(q.id))
    expect(s.ids.sort()).toEqual(want.sort())
    if (mode !== "free") expect(s.angles.size).toBe(1)
    if (mode === "one") expect([...s.angles]).toEqual([1])
    made[s.size] = (made[s.size] ?? 0) + s.plies
  }
  expect(made).toEqual(Object.fromEntries(Object.entries(order).filter(([, n]) => n > 0)))
}

async function json(page: Page): Promise<Contest> {
  await btn(page, "JSON").click()
  const [file] = await Promise.all([page.waitForEvent("download"), btn(page, "Tải JSON").click()])
  return JSON.parse(readFileSync(await file.path(), "utf8")) as Contest
}

test("cả đơn: 3 phương án, giới hạn đề xuất, bảng kế hoạch, JSON đúng đề", async ({ page }) => {
  await page.goto("/#xep")
  await run(page)
  for (const label of ["Tận dụng", "Vải thừa (WA)", "Thời gian", "Tổng vải", "Số sơ đồ", "Số bàn trải", "Định mức TB"])
    await expect(page.getByText(label, { exact: true }).first()).toBeVisible()
  await expect(page.getByText("(đề xuất)")).toHaveCount(3)
  await expect(btn(page, /^[ABC] · \d+ sơ đồ/)).toHaveCount(3)
  for (const total of ["245/245", "190/190", "130/130"]) await expect(page.getByRole("cell", { name: total }).first()).toBeVisible()
  verify(await json(page), sample, "set")

  await btn(page, /^Bàn \d+: sơ đồ/).last().click()
  const last = await page.locator(".marker-svg").getAttribute("aria-label")
  expect(last).not.toBe("Sơ đồ 1")

  const opened = page.url()
  await page.goto("/#lich-su")
  await expect(page.getByText("Đơn · 810 bộ").first()).toBeVisible()
  await page.goto(opened)
  await page.reload()
  await expect(btn(page, "Chỉnh")).toBeVisible()
  await page.goBack()
  await expect(page.getByRole("heading", { name: "Lịch sử" })).toBeVisible()
})

test("chỉnh tay: chồng nhau thì không lưu, khóa rồi giác lại giữ nguyên chỗ", async ({ page }) => {
  await page.goto("/#xep")
  await btn(page, "Tự do").click()
  await run(page)
  await btn(page, "Chỉnh").click()
  const first = page.locator(".edit-piece").first()
  const name = (await first.getAttribute("aria-label"))!
  const box = (await first.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y + 25, { steps: 5 })
  await page.mouse.up()
  await expect(page.getByRole("alert")).toContainText("Mảnh chồng nhau")
  await expect(btn(page, "Lưu")).toBeDisabled()

  await btn(page, "Hủy").click()
  await btn(page, "Chỉnh").click()
  const piece = page.getByRole("button", { name, exact: false }).first()
  await piece.focus()
  await btn(page, "Khóa").click()
  const before = await piece.locator("polygon").getAttribute("points")
  await btn(page, "Giác lại").click()
  await expect(page.getByText("Sơ đồ hợp lệ, có thể lưu.")).toBeVisible({ timeout: 40_000 })
  expect(await piece.locator("polygon").getAttribute("points")).toBe(before)
  await btn(page, "Lưu").click()
  await expect(page.getByText(/đã chỉnh/)).toBeVisible()
  verify(await json(page), sample, "free")
})

test("một sơ đồ: đúng một sơ đồ, có gợi ý, không có bàn trải, còn trong lịch sử", async ({ page }) => {
  await page.goto("/#xep")
  await btn(page, "Một sơ đồ").click()
  await btn(page, "Gợi ý").click()
  await expect(btn(page, "Gợi ý")).toBeEnabled({ timeout: 30_000 })
  const qty = page.getByLabel(/^Số bộ cỡ/)
  const suggested = await qty.evaluateAll((all) => all.reduce((sum, i) => sum + Number((i as HTMLInputElement).value), 0))
  expect(suggested).toBeGreaterThan(0)
  for (const [size, n] of [["S", "0"], ["M", "2"], ["L", "2"], ["XL", "1"]]) await page.getByLabel(`Số bộ cỡ ${size}`, { exact: true }).fill(n)
  await run(page, 1)
  await expect(page.getByRole("heading", { name: "Sơ đồ 1" })).toBeVisible()
  await expect(page.getByText("Bàn trải")).toHaveCount(0)
  const out = await json(page)
  expect(out.markers).toHaveLength(1)
  verify(out, sample, "set", { M: 2, L: 2, XL: 1 })
  await page.goto("/#lich-su")
  await btn(page, "Lẻ").click()
  await expect(page.getByText("Lẻ · 5 bộ").first()).toBeVisible()
  await page.reload()
  await btn(page, "228.json").first().click()
  await expect(btn(page, "Chỉnh")).toBeVisible()
  await btn(page, "Sửa dữ liệu").click()
  await expect(page.getByLabel("Số bộ cỡ M", { exact: true })).toHaveValue("2")
  await expect(page.getByLabel("Số bộ cỡ S", { exact: true })).toHaveValue("0")
})

test("bàn ngắn hơn chi tiết: báo rõ lý do, không có kết quả", async ({ page }) => {
  await page.goto("/#xep")
  const pcs = { W: 1500, order: { M: 5 }, pieces: [{ id: "DAY", size: "M", quantity: 1, vertices: [[0, 0], [1435, 0], [1435, 60], [0, 60]] }] }
  await page.locator("input[type=file]").setInputFiles({ name: "dai.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(pcs)) })
  await page.getByLabel("Dài bàn tối đa").fill("1.400")
  await btn(page, "Chạy xếp").click()
  await expect(page.getByRole("alert")).toContainText("DAY", { timeout: 60_000 })
  await expect(btn(page, "Tải DXF")).toHaveCount(0)
})

test("lần chạy không còn: báo rõ và có đường quay lại", async ({ page }) => {
  for (const id of ["0123456789abcdef", "le-khong-co"]) {
    await page.goto(`/#xep-${id}`)
    await page.reload()
    await expect(page.getByRole("alert")).toBeVisible()
    await btn(page, "Xếp đơn mới").click()
    await expect(btn(page, "Chạy xếp")).toBeVisible()
  }
})

test("phương án vừa lưu vẫn mở, thời gian lấy lúc chạy xong", async ({ page }) => {
  await page.goto("/#xep")
  await run(page, 6)
  const id = (await page.evaluate(() => location.hash)).slice(5)
  const plan = (await (await fetch(`http://127.0.0.1:8090/api/final/plans/${id}`)).json()) as { elapsed_s: number }
  await expect(page.getByText(`${(plan.elapsed_s / 60).toFixed(2).replace(".", ",")} phút`)).toBeVisible()
  // Move the right-most piece out to the right: longer than plan B, but still valid.
  await btn(page, "Chỉnh").click()
  const all = page.locator(".edit-piece")
  const right = await all.evaluateAll((g) => g.map((e) => e.getBoundingClientRect().right))
  await all.nth(right.indexOf(Math.max(...right))).focus()
  for (let i = 0; i < 30; i++) await page.keyboard.press("Shift+ArrowRight")
  await expect(page.getByText("Sơ đồ hợp lệ, có thể lưu.")).toBeVisible()
  await btn(page, "Lưu").click()
  await expect(btn(page, "Chỉnh")).toBeVisible()
  await expect(btn(page, /^A · /)).toHaveAttribute("aria-pressed", "true")
  await expect(btn(page, /^A · /)).toContainText("đã chỉnh")
})

test("thanh điều hướng đứng yên khi cuộn", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 500 })
  await page.goto("/#xep")
  await expect(btn(page, "Chạy xếp")).toBeVisible()
  await page.evaluate(() => scrollTo(0, 400))
  expect((await page.locator("header").boundingBox())!.y).toBe(0)
})
