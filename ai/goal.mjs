import { vi } from './numbers.mjs'

export const goalQuestion = 'Mục tiêu là bao nhiêu mét vải, hay giảm bao nhiêu phần trăm? Bạn viết kèm đơn vị giúp mình nhé.'

// Round decimal readings before subtraction or pricing. Binary 1.005 * 100
// falls just below the half-centimetre boundary.
export function centimetres(total) {
  const [mantissa, power] = total.toExponential().split('e')
  const digits = mantissa.replace('.', '')
  const shift = Number(power) + 3 - digits.length
  const scale = 10n ** BigInt(Math.abs(shift))
  return shift >= 0 ? BigInt(digits) * scale : (BigInt(digits) + scale / 2n) / scale
}

export function validGoal(goal) {
  if (!goal || Object.keys(goal).length !== 2) return false
  const { kind, value } = goal
  if (!Number.isFinite(value) || value <= 0) return false
  if (kind === 'saving_percent') return value >= 0.1 && value <= 50 && Number(value.toFixed(1)) === value
  return (kind === 'saving_m' || kind === 'total') && value <= 1000000 && Number(value.toFixed(2)) === value
}

export function readGoal(now, plan) {
  const [span] = now.goals
  if (now.goals.length !== 1 || span.invalid || now.mentions.length || now.extraNumber ||
      /\d|%|\bphan tram\b/.test(now.remaining)) return { question: goalQuestion }
  const { kind, value } = span
  const goal = { kind, value }
  const total = plan?.total_m
  const known = Number.isFinite(total) && total >= 0
  if (!validGoal(goal) || (known && (
    (kind === 'saving_m' && centimetres(value) >= centimetres(total)) ||
    (kind === 'total' && centimetres(value) * 2n < centimetres(total))))) {
    return { question: known
      ? `Mục tiêu này khác xa kế hoạch đang chọn (${vi(total, 2)} m). Bạn kiểm tra lại số giúp mình nhé.`
      : goalQuestion }
  }
  return { goal }
}

export function goalMessage({ kind, value }, count) {
  const description = kind === 'total' ? `tổng lượng vải không quá ${vi(value)} m` :
    kind === 'saving_m' ? `tiết kiệm ít nhất ${vi(value)} m vải` : `giảm ít nhất ${vi(value)}% lượng vải`
  return `Mục tiêu: ${description}. Mình thử lần lượt ${count} cách và dừng khi đạt.`
}

// Largest acceptable whole-centimetre total. Rounding the required saving
// up here makes the shortfall and the inclusive stop test agree exactly.
export function goalLimit({ kind, value }, base) {
  if (kind === 'total') return centimetres(value)
  if (!base) return null
  if (kind === 'saving_m') return base - centimetres(value)
  const tenths = BigInt(value.toFixed(1).replace('.', ''))
  return base - (base * tenths + 999n) / 1000n
}

const metres = cm => vi(Number(cm) / 100, 2) + ' m'

export function goalConclusion(run, minutes, limit, warning) {
  const [base, ...steps] = run.items
  if (limit === null) return 'Chưa có kết quả gốc để so sánh.'
  const winner = run.items.find(it => it.id === run.best)
  if (!winner) return 'Không có cách nào cho kết quả hợp lệ.'
  const total = centimetres(winner.total_m)
  const count = steps.filter(it => it.state !== 'skipped').length
  if (run.reached_id) {
    if (winner === base) return `Thiết lập hiện tại đã đạt mục tiêu: ${metres(total)}.`
    let line = `Đạt mục tiêu sau ${count} cách thử: ${winner.label} cần ${metres(total)}`
    if (base.total_m !== null) {
      const control = centimetres(base.total_m)
      const saved = control - total
      const tenths = (saved * 1000n + control / 2n) / control
      line += `, ít hơn ${metres(saved)} (${vi(Number(tenths) / 10, 1)}%) so với hiện tại`
    }
    return line + '.' + (warning ? ' ' + warning : '')
  }
  const lowest = winner === base ? `Thấp nhất vẫn là thiết lập hiện tại, ${metres(total)}` :
    `Thấp nhất là ${metres(total)} với ${winner.label}`
  return `Chưa đạt mục tiêu sau ${count} cách thử. ${lowest}, còn thiếu ${metres(total - limit)}. ` +
    `Mỗi lượt chỉ tìm trong ${vi(minutes)} phút, chạy lâu hơn có thể khác.`
}
