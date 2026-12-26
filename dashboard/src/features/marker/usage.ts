import { runName, type Marker, type Run } from "./store"
import { meters, num } from "./format"
import { setsPerPly } from "./layout"

/** Lượng vải của một bản khi trải đủ số lớp của sơ đồ. Độ dài tính bằng mm, `total` và `needed` bằng mét. */
export function usage({ settings, plies, ratio }: Marker, run: Run) {
  const spread = run.length + settings.endLoss, sets = setsPerPly(ratio), total = spread * plies / 1000
  const reserved = 1 + settings.reserve / 100
  return { spread, total, perSet: spread / sets, reservedPerSet: spread / sets * reserved, needed: total * reserved }
}

/** Hai bản mở sẵn: bản đang gửi duyệt hoặc đã duyệt, không có thì bản ngắn nhất, so với bản ngắn nhất còn lại. */
export function defaultPair(runs: Run[], reviewed?: number): { chosen?: Run; other?: Run } {
  const sorted = [...runs].sort((a, b) => a.length - b.length), chosen = sorted.find(r => r.id === reviewed) ?? sorted[0]
  return { chosen, other: sorted.find(r => r !== chosen) }
}

/** Số vải tiết kiệm được, làm tròn tới mm để khớp với số mét ghi trong bảng. Số âm là tốn thêm. */
export function savings(other: number, chosen: number, price: number) {
  const metres = Math.round((other - chosen) * 1000) / 1000
  return { metres, money: Math.round(metres * price) }
}

/** Bảng định mức cho Excel bản tiếng Việt: ngăn bằng dấu chấm phẩy, có BOM để đọc đúng dấu. */
export function normsCsv(marker: Marker, run: Run) {
  const { code, name, plies, ratio, settings } = marker, { perSet, reservedPerSet, needed } = usage(marker, run)
  const rows: [string, string][] = [
    ["Mã hàng", code], ["Sơ đồ", name], ["Kết quả", runName(run)], ["Hiệu suất (%)", num(run.efficiency, 2)],
    ["Dài sơ đồ (m)", meters(run.length)], ["Khổ hữu ích (cm)", num(run.width / 10, 1)], ["Số lớp", String(plies)],
    ["Sản phẩm", String(plies * setsPerPly(ratio))], ["Định mức (m/sp)", meters(perSet)], ["Dự phòng (%)", num(settings.reserve, 1)],
    ["Định mức gồm dự phòng (m/sp)", meters(reservedPerSet)], ["Vải cần (m)", num(needed, 1)],
  ]
  return "\ufeff" + rows.map(row => row.map(v => `"${v.replaceAll('"', '""')}"`).join(";")).join("\r\n")
}
