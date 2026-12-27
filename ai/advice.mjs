import { plain, vi } from './numbers.mjs'

const directions = { one: 'tất cả một chiều', set: 'mỗi bộ một chiều', free: 'tự do' }
const states = { done: 'đã xong', stopped: 'đã dừng', failed: 'thất bại', running: 'đang chạy', queued: 'đang chờ' }

export function advise(reply, plan, plans, { approved, text }) {
  const words = plain(text.toLowerCase())
  const waiting = ['running', 'queued'].includes(plan?.state)
  const complete = p => ['done', 'stopped'].includes(p?.state) && ['A', 'B', 'C'].includes(p.best)
    && Number.isFinite(p.total_m) && p.total_m > 0
  const done = plan && complete(plan)
  const checkedCost = /\b(?:da (?:xem|tinh|kiem tra)|xem xong) (?:chi phi|loi nhuan)\b/.test(words)
  const accepted = approved || /\b(?:da duyet|duyet xong)\b/.test(words)
  let tab = 'order', next = 'Bạn mở Đơn hàng, kiểm tra số lượng và bấm chạy kế hoạch.'
  if (waiting) {
    tab = null
    next = 'Bạn đợi phần mềm chạy xong rồi so sánh các phương án nhé.'
  } else if (done && checkedCost) {
    tab = 'report'
    next = 'Bạn mở Bàn giao để kiểm tra và xuất kết quả.'
  } else if (done && accepted) {
    tab = 'cost'
    next = 'Bạn kiểm tra giá vải ở Chi phí & lợi nhuận rồi mở Bàn giao để xuất kết quả.'
  } else if (done) {
    tab = 'compare'
    next = 'Bạn mở So sánh & duyệt để chọn và duyệt phương án, rồi kiểm tra Chi phí & lợi nhuận trước khi Bàn giao.'
  }
  const status = Object.hasOwn(states, plan?.state) ? states[plan.state] : null
  const state = status ? 'Kế hoạch ' + status : 'Đơn này chưa có kế hoạch'
  const clauses = { trang_thai: [state, 'trạng thái kế hoạch', status ?? 'chưa chạy'] }
  if (done) {
    const efficiency = Number.isFinite(plan.efficiency) && plan.efficiency >= 0 && plan.efficiency <= 100 ? ', hiệu suất ' + vi(plan.efficiency, 2) + '%' : ''
    clauses.phuong_an = [`Phương án ${plan.best} ít vải nhất trong lần này với ${vi(plan.total_m, 2)} m${efficiency}`, 'phương án và hiệu suất']
  }
  // Unnamed orders cannot safely be grouped together.
  const saved = plan?.order_name ? plans.filter(p => p?.order_name === plan.order_name && complete(p)) : []
  if (saved.length) {
    const best = saved.reduce((a, b) => b.total_m < a.total_m ? b : a)
    const direction = Object.hasOwn(directions, best.mode) ? ', hướng ' + directions[best.mode] : ''
    const leader = `Trong ${vi(saved.length)} lần chạy có kết quả đã lưu, ít vải nhất là ${vi(best.total_m, 2)} m (phương án ${best.best}${direction})`
    const comparison = !done ? '' : plan.total_m === best.total_m ? 'đạt mức tốt nhất' : 'chưa phải lần ít vải nhất'
    clauses.lich_su = [leader + (comparison ? ', lần này ' + comparison : ''), 'số lần chạy, mức tốt nhất, hướng và so sánh', comparison]
  }
  clauses.buoc_tiep = [next.slice(0, -1), 'bước tiếp theo']
  const lines = Object.values(clauses).map(([line]) => line + '.')
  return { ...reply, message: lines.join(' '), tab, facts: lines.slice(0, -1), clauses }
}

export function greet(reply, text) {
  const hello = /\b(?:cam on|thanks?)\b/.test(plain(text.toLowerCase())) ? 'Rất vui được giúp bạn!' : 'Chào bạn!'
  const actions = 'Mình có thể tính lời lỗ, so sánh phương án và gợi ý bước tiếp theo cho đơn đang chọn'
  return { ...reply, message: hello + ' Mình là NPC-Bot. ' + actions + '.',
    clauses: { kha_nang: [actions, 'các việc làm được cho đơn này'] } }
}
