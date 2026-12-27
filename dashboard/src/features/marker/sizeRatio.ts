/** Chỉ gợi ý tỉ lệ lúc mở. Làm tròn ở đây không được đổi đơn. */
export function initialRatio(counts: number[]) {
  const base = Math.min(...counts.filter(n => n > 0))
  return counts.map(n => String(Number((n / base).toFixed(2))).replace(".", ","))
}

/** Quy về cùng đơn vị thập phân để so phần dư chính xác, kể cả khi bằng nhau. */
export function allocate(values: string[], total: string): number[] | null {
  if (!/^\d+$/.test(total) || !Number.isSafeInteger(Number(total)) || Number(total) < 1) return null
  const parts = values.map(v => v.trim().replace(",", "."))
  if (parts.some(v => !/^(?:\d+|\d*\.\d+)$/.test(v))) return null
  const digits = Math.max(...parts.map(v => v.split(".")[1]?.length ?? 0))
  const weights = parts.map(v => {
    const [whole, fraction = ""] = v.split(".")
    return BigInt(whole + fraction.padEnd(digits, "0"))
  })
  const sum = weights.reduce((a, b) => a + b, 0n)
  if (!sum) return null
  const products = weights.map(w => w * BigInt(total))
  const counts = products.map(n => Number(n / sum))
  const left = Number(total) - counts.reduce((a, b) => a + b, 0)
  const rank = products.map((n, i) => ({ i, rest: n % sum }))
    .sort((a, b) => Number(b.rest - a.rest) || a.i - b.i)
  for (const { i } of rank.slice(0, left)) counts[i]++
  return counts
}
