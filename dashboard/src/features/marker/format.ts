import { num } from "../../lib/format"
import { sortedSizes, type Ratio } from "../../lib/plan"

export { num }
/** Số mm viết thành cm hoặc mét. */
export const cm = (mm: number, digits = 1) => num(mm / 10, digits)
export const meters = (mm: number, digits = 3) => num(mm / 1000, digits)
export const percent = (value: number) => num(value, 2) + " %"
export const ratioText = (ratio: Ratio) => sortedSizes(Object.keys(ratio)).filter(s => ratio[s]).map(s => `${s}×${ratio[s]}`).join(", ")
/** Số lượng từng cỡ, bỏ cỡ không đặt. Dấu cách cứng giữ tên cỡ đi liền với số. */
export const amountsText = (ordered: Ratio) => sortedSizes(Object.keys(ordered)).filter(s => ordered[s]).map(s => `${s}\u00a0${num(ordered[s])}`).join(", ")
