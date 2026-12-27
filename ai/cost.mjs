import { moneyText, plain, readPrice, scan, vi } from './numbers.mjs'
import { tabs } from './knowledge.mjs'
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
  // Ignore an order code as a price operand. Give readPrice a clause boundary
  // after the price even when the user omits “thì” before the profit question.
  const words = text.normalize('NFC').toLowerCase()
    .replace(/(?<!\p{L})(?:đơn|don)\s+\d+(?![.,\p{L}\d])/gu, ' ')
    .replace(/\s+(?=(?:(?:có|co) )?(?:lời|loi|lỗ|lo|lãi|lai|lợi nhuận|loi nhuan)(?!\p{L}))/gu, ' thì ')
  const now = scan(words)
  const usd = [...now.text.matchAll(/(?<![\d.,-])(\d+(?:[.,]\d+)?)\s*(?:đô(?: la)?|usd|\$)(?!\p{L})/gu)]
  if (usd.length) {
    const price = Number(usd[0][1].replace(',', '.'))
    return usd.length === 1 && !now.prices.length && price > 0 ? price : null
  }
  if (now.prices.length) {
    const { price } = readPrice(now)
    return price ? price / a.rate : null
  }
  return typed ? typed / a.rate : a.quotePrice
}

const money = n => vi(Math.round(Math.abs(n))) + ' đ'
const verdict = n => n < 0 ? 'lỗ' : n > 0 ? 'lãi' : 'hòa vốn'

export async function cost(reply, { text, option, fabric_price }, loadPlan, explanation) {
  const plan = await loadPlan()
  if (['running', 'queued'].includes(plan?.state)) {
    const state = plan.state === 'running' ? 'đang chạy' : 'đang chờ đến lượt'
    return { ...reply, tab: 'order', message: 'Kế hoạch ' + state + '. Bạn đợi chạy xong ở trang Đơn hàng để tính chi phí nhé.' }
  }
  const missing = { ...reply, tab: 'order', message: 'Chưa có kế hoạch hoàn tất. Bạn mở Đơn hàng và chạy kế hoạch trước nhé.' }
  if (plan?.state !== 'done') return missing
  const named = plain(text.toLowerCase()).match(/\b(?:phuong an|pa|ban)\s*([abc])\b/)?.[1]
    ?? text.match(/(?<!\p{L})([ABC])(?!\p{L})/u)?.[1]
  const key = named?.toUpperCase() ?? option ?? plan.best
  if (!['A', 'B', 'C'].includes(key) || !plan.options?.some(o => o.valid && o.key === key)) {
    return { ...reply, tab: 'compare', message: 'Chưa có kết quả cho phương án này. Bạn mở So sánh & duyệt để chọn phương án hợp lệ nhé.' }
  }
  const a = assumptions()
  const price = unitPrice(text, fabric_price, a)
  if (!price) return { ...reply, intent: 'clarify', message: 'Bạn ghi rõ một giá vải theo mét bằng đồng hoặc USD nhé.' }
  const [order, detail] = await Promise.all([loadPlan('/order'), loadPlan('/options/' + key)])
  if (!order || !detail) return missing
  if (!validOrder(order) || !Array.isArray(order.pieces) || detail.key !== key) throw new Error('engine_down')
  const sets = order.order.reduce((sum, row) => sum + row.quantity, 0)
  const result = calculate(scenarios(order, detail), sets, a, price)
  if (!result || !Number.isFinite(result.profit)) throw new Error('engine_down')
  const { profit, gain, fabric, labor, buy } = result
  const outcome = verdict(profit)
  const comparison = gain < 0 ? 'giảm' : gain > 0 ? 'tăng' : 'không đổi'
  const words = plain(text.normalize('NFC').toLowerCase())
  const formula = /\b(?:cach tinh|tinh ra|tinh (?:the nao|nhu|bang)|lam sao tinh|cong thuc|tinh sao)\b/.test(words)
    ? explanation?.split('.')[0] ?? 'Lợi nhuận FOB bằng doanh thu trừ chi phí khác, tiền vải và công trải cắt' : null
  const quote = /\b(?:bao gia|tiet kiem (?:duoc )?bao nhieu tien|(?:loi|lai) them)\b/.test(words)
  const cutting = /\b(?:chi phi cat|tien cong|cong cat|cong trai)\b/.test(words)
  const material = /\b(?:tien vai|chi phi vai|het bao nhieu|ton bao nhieu)\b/.test(words)
  const asksProfit = /\b(?:loi nhuan|(?:loi|lai)(?! them\b)|lo)\b/.test(words)
  const required = []
  const lines = []
  if (formula) lines.push(formula)
  if (cutting) {
    required.push('cong_cat')
    lines.push('Công trải cắt dự kiến là ' + moneyText(labor))
  }
  if (material) {
    required.push('tien_vai')
    lines.push(`Bạn cần khoảng ${moneyText(fabric)} để mua ${vi(buy, 2)} m vải`)
  }
  if (quote) {
    required.push('chenh_bao_gia')
    lines.push(gain > 0 ? 'So với báo giá, bạn tiết kiệm được ' + moneyText(gain)
      : gain < 0 ? 'Lợi nhuận thấp hơn báo giá ' + moneyText(gain) : 'Lợi nhuận bằng mức báo giá')
  }
  if (formula || asksProfit || !required.length) {
    required.push('loi_nhuan')
    const perPiece = /\b(?:moi|mot|tung) (?:cai|ao|san pham|chiec|bo)\b/.test(words)
    if (perPiece) required.push('moi_san_pham')
    const rate = /\b(?:neu|gia vai|usd)\b|\d\s*(?:đô|k)/u.test(words) ? 'Ở giá ' + moneyText(price * a.rate) + '/m, ' : ''
    lines.push(`${rate}phương án ${key} dự kiến ${outcome} ${moneyText(profit)}${perPiece ? ', tức ' + moneyText(profit / sets) + ' mỗi sản phẩm' : ''}`)
  }
  const values = {
    loi_nhuan: [moneyText(profit), 'số tiền cả đơn', outcome],
    moi_san_pham: [moneyText(profit / sets), 'số tiền mỗi sản phẩm', outcome],
    chenh_bao_gia: [moneyText(gain), 'mức chênh lợi nhuận so với báo giá', comparison],
    tien_vai: [moneyText(fabric), 'tiền mua vải'],
    cong_cat: [moneyText(labor), 'tiền công trải cắt'],
    so_met: [vi(buy, 2) + ' m', 'lượng vải cần mua'],
    gia_vai: [moneyText(price * a.rate) + '/m', 'đơn giá vải'],
    phuong_an: [key, 'chữ cái phương án đang tính'],
    trang: [tabs.cost, 'tên trang có giả định'],
  }
  const facts = [
    `Phương án ${key} · Cả đơn ${outcome} ${money(profit)} · ${money(profit / sets)}/sản phẩm`,
    `So với báo giá: ${comparison} ${money(gain)}`,
    `Vải: ${money(fabric)} (${vi(buy, 2)} m) · Công trải cắt: ${money(labor)}`,
    `FOB · Giá bán ${a.sale} USD, chi phí khác ${a.other} USD mỗi sản phẩm · Vải ${money(price * a.rate)}/m · Dự phòng ${a.reserve}% · Tỷ giá ${money(a.rate)}/USD`,
  ]
  const message = lines.map(line => line[0].toUpperCase() + line.slice(1)).join('. ') + '.'
  return { ...reply, tab: 'cost', option: key, message, facts, wording: { values, required, profit, gain, formula, options: [key] } }
}
