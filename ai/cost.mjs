import { moneyText, plain, readCostPrice, vi } from './numbers.mjs'
import { namedOption, validOptions } from './knowledge.mjs'
import { validOrder } from './order.mjs'

// Mirrors marker/costModel.ts on engine vertices. Keep the two price cases in
// costParity.test.ts green when defaults or the page calculation change.
export function assumptions({ reserve = 3, endLoss = 0 } = {}) {
  return {
    rate: 26230, quoteMeters: 0.95, quotePrice: 2.6, quoteLabor: 250, sale: 8, other: 5, share: 50,
    wage: 1290, crew: 2, setup: 15, spreading: 40, cutting: 6.7, reserve, endLoss,
  }
}

export function scenarios(order, detail) {
  const saved = detail?.metrics
  if (!saved || ![saved.total_m, saved.spreads, saved.waste_m, saved.efficiency].every(Number.isFinite)
      || !detail.markers?.length || detail.markers.some(m => !Number.isFinite(m.length_m))) return null
  const perimeter = new Map(order.pieces.map(({ size, id, vertices }) => [JSON.stringify([size, id]),
    vertices.reduce((sum, [x, y], i) => {
      const [a, b] = vertices[(i + 1) % vertices.length]
      return sum + Math.hypot(x - a, y - b) / 1000
    }, 0)]))
  const sheets = detail.markers.map(m => ({
    marker: m.marker_id, ratio: Object.fromEntries(m.ratio.map(r => [r.size, r.sets])),
    plies: m.spreads.reduce((a, b) => a + b, 0), length: m.length_m * 1000, tables: m.spreads.length,
  }))
  const plies = sheets.reduce((sum, s) => sum + s.plies, 0)
  const cut = detail.markers.reduce((sum, m) => sum + m.spreads.length * m.placements.reduce((length, p) =>
    length + perimeter.get(JSON.stringify([p.size, p.piece_id])), 0), 0)
  if (!Number.isFinite(cut) || cut <= 0 || !(plies > 0)) return null
  return { name: detail.name, width: detail.width, sheets, plies, cut, saved }
}

export function calculate(cell, sets, a, price, fob = true) {
  if (!cell || !price || !sets) return null
  const { saved, cut } = cell
  const metrics = { sets, tables: saved.spreads, fabric: saved.total_m, waste: saved.waste_m,
    efficiency: saved.efficiency, spread: saved.total_m + cell.plies * a.endLoss / 1000 }
  const minutes = metrics.tables * a.setup + metrics.spread / a.spreading + cut / a.cutting
  const buy = metrics.spread * (1 + a.reserve / 100), area = buy * cell.width / 1000
  const fabric = buy * price * a.rate, labor = minutes * a.crew * a.wage, cost = fabric + labor
  const quoteFabric = a.quoteMeters * a.quotePrice * a.rate * metrics.sets
  const quote = quoteFabric + a.quoteLabor * metrics.sets
  const gain = (quoteFabric - fabric) * (fob ? 1 : a.share / 100) + a.quoteLabor * metrics.sets - labor
  const profit = (a.sale - a.other) * a.rate * metrics.sets - cost
  const net = metrics.fabric - metrics.waste
  const allocation = [net, metrics.waste, buy - metrics.spread, metrics.spread - net - metrics.waste].map(m => m / buy)
  return { ...cell, metrics, minutes, buy, area, price, cost, fabric, labor, quote, gain, profit, allocation }
}

function unitPrice(text, typed, a) {
  return readCostPrice(text, typed, a.rate, a.quotePrice) ?? {}
}

const money = n => vi(Math.round(Math.abs(n))) + ' đ'
// Both the exact facts and conversational wording own the entire verdict.
export function moneyPhrase(value, quote = false, format = moneyText) {
  if (value === 0) return quote ? 'bằng báo giá' : 'hòa vốn'
  if (quote) return (value > 0 ? 'tăng ' : 'giảm ') + format(value) + ' so với báo giá'
  return (value > 0 ? 'lãi ' : 'lỗ ') + format(value)
}

export async function cost(reply, { text, option, fabric_price, previous = [], turn_count = previous.length }, loadPlan, explanation) {
  const plan = await loadPlan()
  if (['running', 'queued'].includes(plan?.state)) {
    const state = plan.state === 'running' ? 'đang chạy' : 'đang chờ đến lượt'
    return { ...reply, tab: 'order', message: 'Kế hoạch ' + state + '. Bạn đợi chạy xong ở trang Đơn hàng để tính chi phí nhé.' }
  }
  const missing = { ...reply, tab: 'order', message: 'Chưa có kế hoạch hoàn tất. Bạn mở Đơn hàng và chạy kế hoạch trước nhé.' }
  const valid = validOptions(plan)
  if (!valid.length) return missing
  const key = namedOption(text) ?? option ?? plan.best
  if (!valid.some(o => o.key === key)) {
    return { ...reply, tab: 'compare', message: 'Chưa có kết quả cho phương án này. Bạn mở So sánh & duyệt để chọn phương án hợp lệ nhé.' }
  }
  const a = assumptions()
  const { price, base } = unitPrice(text, fabric_price, a)
  if (!price) return { ...reply, intent: 'clarify', message: 'Bạn ghi rõ một giá vải theo mét bằng đồng hoặc USD nhé.' }
  const [order, detail] = await Promise.all([loadPlan('/order'), loadPlan('/options/' + key)])
  if (!order || !detail) return missing
  if (!validOrder(order) || !Array.isArray(order.pieces) || detail.key !== key) throw new Error('engine_down')
  const sets = order.order.reduce((sum, row) => sum + row.quantity, 0)
  const result = calculate(scenarios(order, detail), sets, a, price)
  if (!result || !Number.isFinite(result.profit)) throw new Error('engine_down')
  const { profit, gain, fabric, labor, buy } = result
  const outcome = moneyPhrase(profit)
  const each = moneyPhrase(profit / sets)
  const comparison = moneyPhrase(gain, true)
  const words = plain(text.normalize('NFC').toLowerCase())
  const formula = /\b(?:cach tinh|tinh ra|tinh (?:the nao|nhu|bang)|lam sao tinh|cong thuc|tinh sao)\b/.test(words)
    ? explanation?.split('.')[0] ?? 'Lợi nhuận FOB bằng doanh thu trừ chi phí khác, tiền vải và công trải cắt' : null
  const quote = /\b(?:bao gia|tiet kiem (?:duoc )?bao nhieu tien|(?:loi|lai) them)\b/.test(words)
  const cutting = /\b(?:chi phi cat|tien cong|cong cat|cong trai)\b/.test(words)
  const material = /\b(?:tien vai|chi phi vai|het bao nhieu|ton bao nhieu)\b/.test(words)
  const asksProfit = /\b(?:loi nhuan|(?:loi|lai)(?! them\b)|lo)\b/.test(words)
  // Keep scope and sign together. Rotate only the lead, never the calculation.
  const turn = (text.length + turn_count % 4) % 4
  const lines = []
  const planName = 'phương án ' + key
  if (formula) {
    const intro = ['', 'Mình tính như sau. ', 'Cách tính là thế này. ', 'Mình dùng công thức sau. ']
    lines.push(intro[turn] + formula)
  }
  const perPiece = /\b(?:moi|mot|tung) (?:cai|ao|san pham|chiec|bo|quan)\b/.test(words)
  const whole = !perPiece || /\b(?:ca don|tong)\b/.test(words)
  if (cutting) {
    const lead = ['Công trải cắt dự kiến là', 'Tiền công trải cắt vào khoảng',
      'Mình ước tính công trải cắt là', 'Chi phí trải cắt ước tính là']
    if (perPiece) lines.push(lead[turn] + ' ' + moneyText(labor / sets) + ' mỗi sản phẩm')
    if (whole) lines.push(lead[turn] + ' ' + moneyText(labor) + ' cho cả đơn')
  }
  if (material) {
    const lead = ['Tiền vải cả đơn khoảng', 'Mình ước tính tiền vải là',
      'Cả đơn cần khoảng', 'Bạn dự trù khoảng']
    if (perPiece) {
      const piece = ['Tiền vải mỗi sản phẩm khoảng', 'Mình ước tính tiền vải mỗi sản phẩm là',
        'Chi phí vải mỗi sản phẩm khoảng', 'Bạn dự trù tiền vải mỗi sản phẩm khoảng']
      lines.push(piece[turn] + ' ' + moneyText(fabric / sets))
    }
    if (whole) lines.push(lead[turn] + ' ' + moneyText(fabric) + ' để mua ' + vi(buy, 2) + ' m vải')
  }
  if (formula || asksProfit || (!cutting && !material && !quote)) {
    const rate = !base && /\b(?:neu|gia vai|usd)\b|\$|\d\s*(?:đô|k)/u.test(words) ? ' với giá vải ' + moneyText(price * a.rate) + '/m' : ''
    const lead = ['Với ' + planName + ', cả đơn dự kiến', 'Theo ' + planName + ', cả đơn',
      'Mình tính theo ' + planName + ', cả đơn', 'Nếu chọn ' + planName + ', cả đơn dự kiến']
    const piece = ['Với ' + planName + ', mỗi sản phẩm dự kiến', 'Tính theo ' + planName + ', mỗi sản phẩm',
      'Bình quân mỗi sản phẩm ở ' + planName, 'Nếu chọn ' + planName + ', mỗi sản phẩm dự kiến']
    if (perPiece) lines.push(piece[turn] + ' ' + each + rate)
    if (whole) lines.push(lead[turn] + ' ' + outcome + (perPiece ? '' : rate))
  }
  if (quote) {
    const lead = ['Lợi nhuận cả đơn dự kiến', 'Theo ' + planName + ', lợi nhuận cả đơn',
      'Lợi nhuận dự kiến của cả đơn', 'Với ' + planName + ', lợi nhuận cả đơn dự kiến']
    lines.push(lead[turn] + ' ' + comparison)
  }
  if (base) {
    const adjusted = Math.round(price * a.rate)
    const direction = adjusted > base ? 'tăng' : 'giảm'
    lines[lines.length - 1] += ' với giá vải ' + vi(adjusted) + ' đồng/m (' + direction + ' ' +
      vi(Math.abs(adjusted - base)) + ' đồng so với ' + vi(base) + ')'
  }
  const facts = [
    `Phương án ${key} · Cả đơn ${moneyPhrase(profit, false, money)} · ${moneyPhrase(profit / sets, false, money)}/sản phẩm`,
    `Lợi nhuận ${moneyPhrase(gain, true, money)}`,
    `Vải: ${money(fabric)} (${vi(buy, 2)} m) · Công trải cắt: ${money(labor)}`,
    `FOB · Giá bán ${a.sale} USD, chi phí khác ${a.other} USD mỗi sản phẩm · Vải ${money(price * a.rate)}/m · Dự phòng ${a.reserve}% · Tỷ giá ${money(a.rate)}/USD`,
  ]
  return { ...reply, tab: 'cost', option: key, message: lines.join('. ') + '.', facts }
}
