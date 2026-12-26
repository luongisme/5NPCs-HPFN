import { sizes, type Ratio } from "./plan"

export function num(value: number, digits = 0) {
  return value.toLocaleString("vi-VN", { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
/** Số mm viết thành cm hoặc mét. */
export const cm = (mm: number, digits = 1) => num(mm / 10, digits)
export const meters = (mm: number, digits = 3) => num(mm / 1000, digits)
export const percent = (value: number) => num(value, 2) + " %"
export const ratioText = (ratio: Ratio) => sizes.filter(s => ratio[s]).map(s => `${s}×${ratio[s]}`).join(", ")
