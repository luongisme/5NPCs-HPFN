import type { Size } from "../../lib/plan"

/** Màu nền và viền của mảnh trên giấy trắng, theo mock. Tệp xuất ra luôn dùng màu này. */
export const paperColors: Record<Size, { fill: string; line: string }> = {
  S: { fill: "#bcd0f0", line: "#5b7db8" },
  M: { fill: "#f4d48c", line: "#a67a1c" },
  L: { fill: "#a3d6c4", line: "#3f8a72" },
  XL: { fill: "#e6c3dd", line: "#93527f" },
}
const nightColors: Record<Size, { fill: string; line: string }> = {
  S: { fill: "#2c4470", line: "#8fb0e6" },
  M: { fill: "#5e4814", line: "#e0b354" },
  L: { fill: "#1f5445", line: "#6cc2a6" },
  XL: { fill: "#5c334e", line: "#d391be" },
}
const screenLines = { S: "#445f94", M: "#88631a", L: "#2b705b", XL: "#83416f" }
const pair = (size: Size, part: "fill" | "line") => `light-dark(${part === "line" ? screenLines[size] : paperColors[size].fill}, ${nightColors[size][part]})`

/** Màu của hình rập không nói về cỡ nào. */
export const pieceTint = "light-dark(#dfebf5, #345478)"

/** Màu trên màn hình, tự đổi theo giao diện sáng hoặc tối. */
export const sizeColors: Record<Size, { fill: string; line: string }> = {
  S: { fill: pair("S", "fill"), line: pair("S", "line") },
  M: { fill: pair("M", "fill"), line: pair("M", "line") },
  L: { fill: pair("L", "fill"), line: pair("L", "line") },
  XL: { fill: pair("XL", "fill"), line: pair("XL", "line") },
}
