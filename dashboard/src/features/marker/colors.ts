import type { Size } from "../../lib/plan"

/** Màu nền và viền của mảnh trên giấy trắng, theo mock. Tệp xuất ra luôn dùng màu này. */
const paper: Record<Size, { fill: string; line: string }> = {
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
const screenLines: Record<string, string> = { S: "#445f94", M: "#88631a", L: "#2b705b", XL: "#83416f" }
const pair = (size: Size, part: "fill" | "line") => `light-dark(${part === "line" ? screenLines[size] : paper[size].fill}, ${nightColors[size][part]})`

/** Màu của hình rập không nói về cỡ nào. */
export const pieceTint = "light-dark(#dfebf5, #345478)"

/** Màu trên màn hình, tự đổi theo giao diện sáng hoặc tối. */
const screen: Record<Size, { fill: string; line: string }> = {
  S: { fill: pair("S", "fill"), line: pair("S", "line") },
  M: { fill: pair("M", "fill"), line: pair("M", "line") },
  L: { fill: pair("L", "fill"), line: pair("L", "line") },
  XL: { fill: pair("XL", "fill"), line: pair("XL", "line") },
}

type Palette = typeof paper
const hues = new Map<string, number>()
function palette(base: Palette, dark: boolean): Palette {
  return new Proxy(base, {
    get(target, size: string) {
      if (Object.hasOwn(target, size)) return target[size]
      if (!hues.has(size)) hues.set(size, (18 + hues.size * 137.508) % 360)
      const h = hues.get(size)
      const fill = `hsl(${h} 64% 82%)`, line = `hsl(${h} 54% 34%)`
      return dark ? { fill: `light-dark(${fill}, hsl(${h} 48% 27%))`, line: `light-dark(${line}, hsl(${h} 58% 72%))` } : { fill, line }
    },
  })
}
export const paperColors = palette(paper, false)
export const sizeColors = palette(screen, true)
