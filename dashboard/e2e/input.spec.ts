import { expect, test } from "@playwright/test"

test("đơn mẫu điền sẵn đúng số lượng, khổ vải bị khóa", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto("/#xep")
  for (const [size, sets] of Object.entries({ S: "245", M: "245", L: "190", XL: "130" }))
    await expect(page.getByLabel(`Số bộ cỡ ${size}`, { exact: true })).toHaveValue(sets)
  await expect(page.getByLabel("Rộng")).toHaveValue("1500")
  await expect(page.getByLabel("Rộng")).not.toBeEditable()
  await expect(page.getByRole("button", { name: "Chạy xếp" })).toBeEnabled()
  expect(errors).toEqual([])
})

for (const width of [1440, 768, 375])
  test(`không tràn ngang ở ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/#xep")
    await expect(page.getByRole("button", { name: "Chạy xếp" })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
