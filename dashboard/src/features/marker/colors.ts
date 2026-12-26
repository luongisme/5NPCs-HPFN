import type { Size } from "../../lib/plan"

export const sizeColors: Record<Size, { fill: string; line: string }> = {
  S: { fill: "#bcd0f0", line: "#5b7db8" },
  M: { fill: "#f4d48c", line: "#a67a1c" },
  L: { fill: "#a3d6c4", line: "#3f8a72" },
  XL: { fill: "#e6c3dd", line: "#93527f" },
}
