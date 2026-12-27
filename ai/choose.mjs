import { moneyText, vi } from './numbers.mjs'
import { centimetres } from './goal.mjs'
import { modeWarning } from './understand.mjs'

export const noPlan = 'Bạn chọn một kế hoạch đã xong trước, rồi mình so các phương án.'
const measures = { fabric: 'total_m', spreads: 'spreads', markers: 'markers' }
const units = { fabric: 'vải', spreads: 'bàn trải', markers: 'sơ đồ' }

function amount(total, price) {
  if (total === null || price === null) return null
  const value = (centimetres(total) * BigInt(price) + 50n) / 100n
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('engine_down')
  return Number(value)
}

function row(key, label, { total_m, markers, spreads }, price) {
  return { key, label, total_m, markers, spreads, amount: amount(total_m, price) }
}

function lowest(rows, field) {
  return rows.reduce((a, b) => {
    const difference = b[field] - a[field] || b.total_m - a.total_m ||
      b.spreads - a.spreads || b.markers - a.markers
    return difference < 0 ? b : a
  })
}

function tradeoff(option, fabric, field, join = ', ') {
  const fewer = `ít hơn ${vi(fabric[field] - option[field])} ${units[field]}`
  const base = centimetres(fabric.total_m)
  const extra = centimetres(option.total_m) - base
  if (!extra) return fewer + '.'
  const percent = base > 0n ? ` (${vi(Number(extra) * 100 / Number(base), 1)}%)` : ''
  return `${fewer}${join}tốn thêm ${vi(Number(extra) / 100, 2)} m vải${percent}.`
}

function recommendation(rows, priority, fabric, winner) {
  if (!winner) {
    const names = field => rows.filter(r => r[field] === lowest(rows, field)[field]).map(r => r.key).join(' và ')
    const spreads = names('spreads'), markers = names('markers')
    const other = spreads === markers ? 'ít bàn trải và ít sơ đồ nhất' : 'ít bàn trải nhất, còn ' + markers + ' ít sơ đồ nhất'
    return `Nếu muốn tiết kiệm vải, bạn chọn ${names('total_m')} (${vi(fabric.total_m, 2)} m). Phương án ${spreads} ${other}.`
  }
  if (!priority) {
    return `Phương án ${winner.key} ít vải nhất, ít bàn trải nhất và ít sơ đồ nhất, nên chọn ${winner.key}.`
  }
  const lead = `Ưu tiên ít ${units[priority]}: chọn phương án ${winner.key}, `
  if (priority === 'fabric') {
    const spreads = lowest(rows, 'spreads')
    const alternative = spreads.spreads < fabric.spreads
      ? ` Phương án ${spreads.key} ${tradeoff(spreads, fabric, 'spreads', ' nhưng ')}` : ''
    return lead + vi(fabric.total_m, 2) + ' m vải.' + alternative
  }
  const extra = winner.total_m > fabric.total_m
    ? ` So với phương án ít vải nhất là ${fabric.key}: ${tradeoff(winner, fabric, priority)}` : ''
  return lead + vi(winner[priority]) + ' ' + units[priority] + '.' + extra
}

function planChoice(plan, priority, price) {
  if (plan?.state !== 'done' || !Array.isArray(plan.options)) return { intent: 'clarify', message: noPlan }
  const rows = plan.options.filter(o => o?.valid === true && typeof o.key === 'string' && o.key &&
    Object.values(measures).every(field => Number.isFinite(o[field]) && o[field] >= 0))
    .map(o => row(o.key, typeof o.name === 'string' ? o.name : o.key, o, price))
  if (!rows.length) return { intent: 'clarify', message: noPlan }
  const fabric = lowest(rows, 'total_m')
  const winner = priority ? lowest(rows, measures[priority]) :
    rows.find(r => rows.every(o => r.total_m <= o.total_m && r.spreads <= o.spreads && r.markers <= o.markers))
  const pick = winner ?? fabric
  const leaders = {}
  const values = {
    phuong_an: [pick.key, 'chữ cái phương án nên chọn', priority ? 'ít ' + units[priority] + ' nhất' : 'ít vải nhất'],
    so_met: [vi(pick.total_m, 2) + ' m', 'lượng vải của phương án đề xuất'],
    so_ban: [vi(pick.spreads) + ' bàn trải', 'số bàn trải của phương án đề xuất'],
    so_so_do: [vi(pick.markers) + ' sơ đồ', 'số sơ đồ của phương án đề xuất'],
  }
  for (const [kind, field] of Object.entries(measures)) {
    const min = lowest(rows, field)[field]
    leaders[kind] = rows.filter(row => row[field] === min).map(row => row.key)
    const name = { fabric: 'it_vai', spreads: 'it_ban', markers: 'it_so_do' }[kind]
    values[name] = [leaders[kind].join(' và '), 'chữ cái phương án ít ' + units[kind] + ' nhất']
  }
  const required = ['phuong_an']
  let message = recommendation(rows, priority, fabric, winner)
  if (price !== null) {
    const option = pick
    values.tien_vai = [moneyText(option.amount), 'tiền vải của phương án đề xuất']
    values.gia_vai = [moneyText(price) + '/m', 'đơn giá vải']
    required.push('tien_vai')
    message += ` Với giá ${moneyText(price)}/m, ${option.key} cần ${moneyText(option.amount)} tiền vải.`
    if (option.amount > fabric.amount) {
      message += ` ${option.key} tốn thêm ${moneyText(option.amount - fabric.amount)} so với ${fabric.key}.`
    }
  }
  return { message, title: 'Kế hoạch đang chọn', rows, price, best: winner?.key ?? null, warning: null, tab: 'compare',
    wording: { values, required, leaders, options: rows.map(row => row.key) } }
}

function runChoice({ items: all, best, goal, reached_id }, price) {
  const items = all.filter(it => it.state !== 'skipped')
  const rows = items.map(it => row(it.id, it.label, it, price))
  const [base] = rows
  const winner = items.find(it => it.id === best)
  const rate = `giá ${moneyText(price)}/m`
  const warning = winner ? modeWarning(items[0].settings, winner.settings) : null
  const values = { gia_vai: [moneyText(price) + '/m', 'đơn giá vải'] }
  const required = []
  if (base.amount !== null) {
    values.tien_vai = [moneyText(base.amount), 'tiền vải khi giữ nguyên thiết lập']
    required.push('tien_vai')
  }
  let message
  if (base.amount === null) {
    message = 'Chưa có kết quả gốc để so sánh.'
  } else if (items.length === 1) {
    message = `Thiết lập này cần ${moneyText(base.amount)} tiền vải với ${rate}.`
  } else if (winner?.verdict === 'less' || (goal && winner && winner !== items[0])) {
    const saved = base.amount - rows.find(r => r.key === best).amount
    values.tiet_kiem = [moneyText(saved), 'tiền tiết kiệm so với thiết lập gốc']
    values.phuong_an = [winner.id, 'mã lượt tiết kiệm nhất']
    required.splice(0, 1, 'tiet_kiem', 'phuong_an')
    message = `Với ${rate}, ${winner.label} tiết kiệm ${moneyText(saved)} so với khi giữ nguyên thiết lập.`
  } else {
    message = `Chưa thấy cách nào tiết kiệm rõ. Giữ nguyên thiết lập cần ${moneyText(base.amount)} tiền vải với ${rate}.`
  }
  if (warning) message += ' ' + warning
  const badge = base.amount === null ? reached_id ?? null : best
  return { message, title: 'Lượt chạy thử', rows, price, best: items.length > 1 ? badge : null, warning, tab: null,
    wording: { values, required, suffix: warning } }
}

export async function choose({ priority, scope, price, ...reply }, run, loadPlan) {
  if (scope !== 'plan' && run?.state === 'done') return { ...reply, ...runChoice(run, price) }
  if (scope === 'run' && run?.state === 'running') {
    return { ...reply, intent: 'clarify', message: 'Lượt chạy thử chưa xong. Bạn đợi kết quả rồi hỏi lại nhé.' }
  }
  return { ...reply, ...planChoice(await loadPlan(), priority, price) }
}
