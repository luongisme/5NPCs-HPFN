import { expect, test } from "vitest"
import { readCsv, toColors } from "./orderTable"

test("đọc CSV của Excel tiếng Việt: dấu chấm phẩy, dấu chấm hàng nghìn, bỏ dòng tổng", () => {
  const text = "\ufeffMã;Màu;S;M;L;XL;Tổng\r\n1;Đen;1.100;20;;40;1160\r\n2;\"Xám\";5;6;7;8;26\r\n;Tổng;1105;26;7;48;1186\r\n"
  expect(toColors(readCsv(text))).toEqual([
    { name: "Đen", amounts: { S: 1100, M: 20, L: 0, XL: 40 } },
    { name: "Xám", amounts: { S: 5, M: 6, L: 7, XL: 8 } },
  ])
})

test("tiêu đề nằm dưới vài dòng khác và các cỡ đảo thứ tự", () => {
  const rows = [["Đơn hàng tháng 1"], ["XL", "L", "M", "S", "Color"], ["4", "3", "2", "1", "Navy"]]
  expect(toColors(rows)).toEqual([{ name: "Navy", amounts: { S: 1, M: 2, L: 3, XL: 4 } }])
})

test("không có tiêu đề thì cột đầu là màu, dòng thiếu số hoặc có chữ bị bỏ", () => {
  expect(toColors([["Đen", "1", "2", "3", "4"], ["Xám", "1", "", "3", "4"], ["Be", "1", "x", "3", "4"]])).toHaveLength(1)
  expect(toColors(readCsv("linh tinh"))).toEqual([])
})
