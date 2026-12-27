import type { OptionDetail, ServerOrder } from "../../lib/api"
import type { Ratio } from "../../lib/plan"
import { runName, type Run } from "./store"
import { meters, num } from "./format"
import { setsPerPly } from "./layout"

/** Lượng vải của một bản khi trải đủ số lớp của sơ đồ. Độ dài tính bằng mm, `total` bằng mét. */
export function usage(run: Run) {
  const plies = run.spreads.reduce((sum, n) => sum + n, 0)
  const spread = run.length, total = plies ? spread * plies / 1000 : undefined
  return { spread, plies, total, perSet: spread / setsPerPly(run.ratio) }
}

/** Số vải tiết kiệm được, làm tròn tới mm để khớp với số mét ghi trong bảng. Số âm là tốn thêm. */
export function savings(other: number, chosen: number, price: number) {
  const metres = Math.round((other - chosen) * 1000) / 1000
  return { metres, money: Math.round(metres * price) }
}

/** Bảng định mức cho Excel bản tiếng Việt: ngăn bằng dấu chấm phẩy, có BOM để đọc đúng dấu. */
export function normsCsv(run: Run) {
  const { code, name, ratio } = run, { perSet, total, plies } = usage(run)
  const rows: [string, string][] = [
    ["Mã hàng", code], ["Sơ đồ", name], ["Kết quả", runName(run)], ["Hiệu suất (%)", num(run.efficiency, 2)],
    ["Dài sơ đồ (m)", meters(run.length)], ["Khổ hữu ích (cm)", num(run.width / 10, 1)], ["Số lớp", plies ? String(plies) : "–"],
    ["Sản phẩm", plies ? String(plies * setsPerPly(ratio)) : "–"], ["Định mức (m/sp)", meters(perSet)],
    ["Vải cần (m)", total == null ? "–" : num(total, 1)],
  ]
  return "\ufeff" + rows.map(row => row.map(v => `"${v.replaceAll('"', '""')}"`).join(";")).join("\r\n")
}

/** Một dòng cho mỗi bàn. Đối chiếu theo từng cỡ để phát hiện cả trường hợp đủ tổng nhưng sai cỡ. */
export function cuttingTable(detail: OptionDetail, ordered: ServerOrder["order"]) {
  const totals: Ratio = Object.fromEntries(ordered.map(r => [r.size, 0]))
  let total = 0
  const rows = detail.markers.flatMap(marker => {
    const ratio = Object.fromEntries(marker.ratio.map(r => [r.size, r.sets]))
    return marker.spreads.map(plies => {
      const cut = Object.fromEntries(marker.ratio.map(({ size, sets }) => [size, sets * plies]))
      for (const [size, count] of Object.entries(cut)) {
        totals[size] = (totals[size] ?? 0) + count
        total += count
      }
      return { marker, ratio, plies, cut, total }
    })
  })
  const matches = ordered.every(r => totals[r.size] === r.quantity) && ordered.reduce((n, r) => n + r.quantity, 0) === total
  return { rows, totals, total, matches }
}
