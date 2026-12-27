import { plain, vi } from './numbers.mjs'
import { modeNames, tabs, validOptions } from './knowledge.mjs'

const states = { done: 'đã xong', stopped: 'đã dừng', failed: 'thất bại', running: 'đang chạy', queued: 'đang chờ' }
const complete = p => ['done', 'stopped'].includes(p?.state) && ['A', 'B', 'C'].includes(p.best)
  && Number.isFinite(p.total_m) && p.total_m > 0

export function advise(reply, plan, plans, { approved, text }, detail) {
  if (plan?.state === 'stopped') {
    const valid = validOptions(detail)
    const best = valid.find(o => o.key === detail.best) ?? valid.find(o => o.key === plan.best) ?? valid[0]
    const summary = plan
    const same = best && best.key === summary.best
    plan = { ...summary, best: best?.key, total_m: best?.total_m ?? (same ? summary.total_m : null),
      efficiency: best?.efficiency ?? (same ? summary.efficiency : null) }
    plans = plans.map(row => row === summary ? plan : row)
  }
  const words = plain(text.toLowerCase())
  const waiting = ['running', 'queued'].includes(plan?.state)
  const done = complete(plan)
  const run = /\b(?:chay (?:lai )?don|muon chay|cach chay)\b/.test(words)
  const checkedCost = /\b(?:da (?:xem|tinh|kiem tra)|xem xong) (?:chi phi|loi nhuan)\b/.test(words)
  const accepted = approved || /\b(?:da duyet|duyet xong)\b/.test(words)
  let tab = 'order', next = 'Bạn mở Đơn hàng, kiểm tra số lượng rồi bấm chạy kế hoạch.'
  if (waiting) {
    tab = null
    next = 'Bạn đợi phần mềm chạy xong rồi so sánh các phương án nhé.'
  } else if (done && !run) {
    tab = checkedCost ? 'report' : accepted ? 'cost' : 'compare'
    next = {
      compare: 'Bạn mở So sánh & duyệt để chọn phương án nhé.',
      cost: 'Bạn kiểm tra giá vải ở Chi phí & lợi nhuận trước khi bàn giao nhé.',
      report: 'Bạn mở Bàn giao để kiểm tra và xuất kết quả.',
    }[tab]
  }
  const status = Object.hasOwn(states, plan?.state) ? states[plan.state] : 'chưa chạy'
  const values = { trang_thai: [status, 'trạng thái kế hoạch', status] }
  const required = []
  if (tab) {
    values.trang = [tabs[tab], 'tên trang tiếp theo', run ? 'kiểm tra số lượng rồi chạy kế hoạch' : 'bước tiếp theo']
    required.push('trang')
  } else required.push('trang_thai')
  const facts = ['Kế hoạch ' + status + '.']
  const options = []
  let lead = waiting ? facts[0] : ''
  if (done && !run) {
    const efficiency = Number.isFinite(plan.efficiency) && plan.efficiency >= 0 && plan.efficiency <= 100
    values.phuong_an = [plan.best, 'chữ cái phương án ít vải nhất của lần này']
    options.push(plan.best)
    values.so_met = [vi(plan.total_m, 2) + ' m', 'lượng vải lần này']
    if (efficiency) values.hieu_suat = [vi(plan.efficiency, 2) + '%', 'hiệu suất']
    facts.push(`Phương án ${plan.best} · ${values.so_met[0]}` + (efficiency ? ' · Hiệu suất ' + values.hieu_suat[0] : ''))
    lead = `Phương án ${plan.best} dùng ít vải nhất trong lần này.`
  }
  const saved = plan?.order_name ? plans.filter(p => p?.order_name === plan.order_name && complete(p)) : []
  if (saved.length && !run) {
    const best = saved.reduce((a, b) => b.total_m < a.total_m ? b : a)
    const top = done && plan.total_m === best.total_m
    values.so_lan_chay = [vi(saved.length), 'số lần chạy đã lưu']
    values.it_nhat = [vi(best.total_m, 2) + ' m', 'mức ít vải nhất đã lưu', !done ? '' : top ? 'bằng lần này' : 'thấp hơn lần này']
    values.ban_tot = [best.best, 'chữ cái phương án tốt nhất đã lưu']
    options.push(best.best)
    if (Object.hasOwn(modeNames, best.mode)) values.huong = [modeNames[best.mode], 'hướng của lần ít vải nhất']
    const direction = values.huong ? ' · ' + values.huong[0] : ''
    facts.push(`${saved.length} lần chạy · Ít vải nhất ${values.it_nhat[0]} (phương án ${best.best})${direction}`)
    if (done) {
      facts.push(top ? 'Lần này đạt mức ít vải nhất.' : 'Lần này chưa phải lần ít vải nhất.')
      if (/\b(?:tot|on|danh gia)\b/.test(words)) {
        required.push('so_met')
        lead = top ? `Bạn đã đạt mức ít vải nhất trong các lần chạy đã lưu, ${values.so_met[0]}.`
          : `Lần này dùng ${values.so_met[0]}, còn lần tốt nhất chỉ cần ${values.it_nhat[0]}.`
      }
    }
  }
  const wording = { values, required, options, leaders: { fabric: options } }
  return { ...reply, ...(done && !run && { option: plan.best }), message: [lead, next].filter(Boolean).join(' '), tab, facts, wording }
}

export function greet(reply, text) {
  const hello = /\b(?:cam on|thanks?)\b/.test(plain(text.toLowerCase())) ? 'Rất vui được giúp bạn!' : 'Chào bạn!'
  const message = hello + ' Mình là NPC-Bot. Mình có thể tính lời lỗ, so sánh phương án và gợi ý bước tiếp theo cho đơn bạn chọn.'
  return { ...reply, message, wording: { values: {}, required: [], answers: [message] } }
}
