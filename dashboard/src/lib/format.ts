export function num(value: number, digits = 0) {
  return value.toLocaleString("vi-VN", { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
/** Người Việt gõ 45.000 là bốn mươi lăm nghìn. Chỉ dùng cho mm và tiền; 1.250 m thì không. */
export function parseBig(text: string): number | null {
  const t = text.replace(/\s/g, "")
  const v = Number((/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(t) ? t.replaceAll(".", "") : t).replace(",", "."))
  return t !== "" && Number.isFinite(v) && v > 0 ? v : null
}
export const money = (value: number) => num(value) + " đ"
export const meters = (value: number) => num(value, 2) + " m"
export const seconds = (ms: number) => num(ms / 1000, 2) + " s"
