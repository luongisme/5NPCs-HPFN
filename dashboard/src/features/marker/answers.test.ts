import { beforeEach, expect, test } from "vitest"
import { answer, suggestions } from "./answers"
import { changeFabric, firstState, getState, setOrdered, setPrice, setState } from "./store"

const ask = (question: string) => answer(question, getState())
beforeEach(() => setState(firstState()))

test("tóm tắt sơ đồ đang mở, có dấu hay không dấu đều hiểu", () => {
  expect(ask("Sơ đồ này đạt bao nhiêu?").text).toBe(
    "SD-01 của mã 228 (S×1, M×1, L×1) đạt hiệu suất 85,54 %, dài 2,526 m, đã đặt 66/66 chi tiết. Định mức 0,842 m mỗi sản phẩm, trải 190 lớp được 570 sản phẩm.")
  expect(ask("hieu suat the nao")).toEqual(ask("Hiệu suất thế nào"))
})

test("so hai phương án, báo khi số lượng đã đổi", () => {
  expect(ask("Phương án nào ít vải hơn?").text).toMatch(/^Tối ưu vải ít vải hơn 1,7 m\. Tối ưu vải: 705,7 m vải, 6 sơ đồ, 8 bàn/)
  setOrdered("228", { S: 1, M: 1, L: 1, XL: 1 })
  expect(ask("So sánh phương án").text).toMatch("Chưa có phương án ghi sẵn cho số lượng này")
})

test("tiền vải cần có giá, chữ giác không bị hiểu là giá", () => {
  expect(ask("Tốn bao nhiêu tiền vải?")).toMatchObject({ text: expect.stringMatching("chưa có giá vải"), link: { hash: "#giac/m1/don/gia-vai" } })
  setPrice("228", 100_000)
  expect(ask("giá vải bao nhiêu").text).toMatch(/480,0 m vải cho 570 sản phẩm, khoảng 47\.998\.000 đ với giá 100\.000 đ\/m, tức 84\.200 đ/)
  expect(ask("Sơ đồ giác xong chưa?").text).toMatch("hiệu suất")
})

test("lỗi trên sơ đồ, đơn hàng và việc duyệt", () => {
  expect(ask("Có lỗi gì không?").text).toMatch("SD-01 hợp lệ")
  changeFabric("228", { direction: 2 })
  expect(ask("Có lỗi gì không?").text).toMatch(/chưa hợp lệ: \d+ chi tiết sai chiều vải/)
  expect(ask("Đơn này đặt mấy cái?").text).toMatch("810 sản phẩm (S\u00a0245, M\u00a0245, L\u00a0190, XL\u00a0130)")
  setState(firstState())
  expect(ask("Sơ đồ nào chưa duyệt?")).toMatchObject({ text: expect.stringMatching("đã duyệt 0/6 sơ đồ. Chờ duyệt: SD-02"), link: { hash: "#giac/m2/so-sanh" } })
})

test("câu ngoài phạm vi thì nói rõ, các câu gợi ý đều trả lời được", () => {
  expect(ask("Thời tiết hôm nay?").text).toMatch("chưa trả lời được")
  expect(ask("Lợi nhuận bao nhiêu?").text).toMatch("chưa trả lời được")
  for (const question of suggestions) expect(ask(question).text).not.toMatch("chưa trả lời được")
})
