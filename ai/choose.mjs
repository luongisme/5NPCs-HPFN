import { vi } from './numbers.mjs'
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
    const sentences = Object.entries(measures).map(([kind, field]) => {
      const value = lowest(rows, field)[field]
      const leaders = rows.filter(r => r[field] === value).map(r => r.key).join(' và ')
      const count = kind === 'fabric' ? vi(value, 2) + ' m' : vi(value) + ' ' + units[kind]
      return `Ít ${units[kind]} nhất là ${leaders} (${count}).`
    })
    return sentences.join(' ') + ' Bạn ưu tiên điều nào thì chọn theo điều đó.'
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
  let message = recommendation(rows, priority, fabric, winner)
  if (price !== null) {
    const option = winner ?? fabric
    message += ` Với giá ${vi(price)} đ một mét, ${option.key} cần ${vi(option.amount)} đ tiền vải.`
    if (option.amount > fabric.amount) {
      message += ` ${option.key} tốn thêm ${vi(option.amount - fabric.amount)} đ so với ${fabric.key}.`
    }
  }
  return { message, title: 'Kế hoạch đang chọn', rows, price, best: winner?.key ?? null, warning: null, tab: 'compare' }
}

function runChoice({ items: all, best, goal, reached_id }, price) {
  const items = all.filter(it => it.state !== 'skipped')
  const rows = items.map(it => row(it.id, it.label, it, price))
  const [base] = rows
  const winner = items.find(it => it.id === best)
  const rate = `giá ${vi(price)} đ một mét`
  const warning = winner ? modeWarning(items[0].settings, winner.settings) : null
  let message
  if (base.amount === null) {
    message = 'Chưa có kết quả gốc để so sánh.'
  } else if (items.length === 1) {
    message = `Thiết lập này cần ${vi(base.amount)} đ tiền vải với ${rate}.`
  } else if (winner?.verdict === 'less' || (goal && winner && winner !== items[0])) {
    const saved = base.amount - rows.find(r => r.key === best).amount
    message = `Với ${rate}, ${winner.label} tiết kiệm ${vi(saved)} đ so với khi giữ nguyên thiết lập.`
  } else {
    message = `Chưa thấy cách nào tiết kiệm rõ. Giữ nguyên thiết lập cần ${vi(base.amount)} đ tiền vải với ${rate}.`
  }
  if (warning) message += ' ' + warning
  const badge = base.amount === null ? reached_id ?? null : best
  return { message, title: 'Lượt chạy thử', rows, price, best: items.length > 1 ? badge : null, warning, tab: null }
}

export async function choose({ priority, scope, price, ...reply }, run, loadPlan) {
  if (scope !== 'plan' && run?.state === 'done') return { ...reply, ...runChoice(run, price) }
  if (scope === 'run' && run?.state === 'running') {
    return { ...reply, intent: 'clarify', message: 'Lượt chạy thử chưa xong. Bạn đợi kết quả rồi hỏi lại nhé.' }
  }
  return { ...reply, ...planChoice(await loadPlan(), priority, price) }
}
