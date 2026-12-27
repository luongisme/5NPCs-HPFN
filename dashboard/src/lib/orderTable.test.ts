import { expect, test } from "vitest"
import { readCsv, toOrdered } from "./orderTable"

test("tiêu đề theo đúng cỡ của đơn, kể cả cỡ số, cỡ tự đặt và chữ thường", () => {
  expect(toOrdered(readCsv("28,FREE,4XL,mini\n1,2,3,4"), ["28", "FREE", "4XL", "Mini"])?.ordered)
    .toEqual({ "28": 1, FREE: 2, "4XL": 3, Mini: 4 })
  expect(toOrdered(readCsv("28\n9"), ["28"])?.ordered).toEqual({ "28": 9 })
})

test.each([
  ["2026,12\nXS,XXL\n1,2", { XS: 1, XXL: 2 }],
  ["Color,38,40\nBlue,7,12", { "38": 7, "40": 12 }],
  ["38,40\n7,12", { "38": 7, "40": 12 }],
  ["Color,38,40\nSize,S,XL\nRed,3,9", { S: 3, XL: 9 }],
] as const)("R3.5 ưu tiên tiêu đề cỡ chữ, sau đó cỡ số: %s", (csv, ordered) => {
  expect(toOrdered(readCsv(csv))).toEqual({ ordered, lines: 1 })
})

test("đọc CSV của Excel tiếng Việt: dấu chấm phẩy, dấu chấm hàng nghìn, cộng các màu, bỏ dòng tổng", () => {
  const text = "\ufeffMã;Màu;S;M;L;XL;Tổng\r\n1;Đen;1.100;20;;40;1160\r\n2;\"Xám\";5;6;7;8;26\r\n;Tổng;1105;26;7;48;1186\r\n"
  expect(toOrdered(readCsv(text))).toEqual({ ordered: { S: 1105, M: 26, L: 7, XL: 48 }, lines: 2 })
})

test("chỉ có các cột cỡ, đảo thứ tự và nằm dưới vài dòng khác", () => {
  expect(toOrdered([["Đơn hàng tháng 1"], ["XL", "L", "M", "S"], ["4", "3", "2", "1"]])).toEqual({ ordered: { S: 1, M: 2, L: 3, XL: 4 }, lines: 1 })
})

test("dòng không tên nằm dưới các dòng có tên là dòng tổng", () => {
  expect(toOrdered([["Màu", "S", "M", "L", "XL"], ["Đen", "1", "2", "3", "4"], ["Be", "1", "2", "3", "4"], ["", "2", "4", "6", "8"]]))
    .toEqual({ ordered: { S: 2, M: 4, L: 6, XL: 8 }, lines: 2 })
})

test("thiếu tiêu đề cỡ hoặc số lượng có chữ thì không đọc", () => {
  expect(toOrdered([["Đen", "1", "2", "3", "4"]])).toBeNull()
  expect(toOrdered([["S", "M", "L", "XL"], ["1", "x", "3", "4"]])).toBeNull()
  expect(toOrdered(readCsv("linh tinh"))).toBeNull()
})

test("nhận cỡ ngoài S đến XL cả khi không có bốn cột cũ", () => {
  expect(toOrdered(readCsv("XXS,XS,XXL,XXXL,2XL,3XL\n1,2,3,4,5,6"))?.ordered)
    .toEqual({ XXS: 1, XS: 2, XXL: 3, XXXL: 4, "2XL": 5, "3XL": 6 })
})
