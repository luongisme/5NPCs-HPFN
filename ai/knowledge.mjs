import { readFileSync } from 'node:fs'
import { vi } from './numbers.mjs'

export const modeNames = { one: 'Một chiều cả sơ đồ', set: 'Một chiều theo bó', free: 'Hai chiều' }
export const tabs = {
  list: 'Danh sách đơn hàng', order: 'Đơn hàng', marker: 'Giác sơ đồ',
  compare: 'So sánh & duyệt', cost: 'Chi phí & lợi nhuận', report: 'Bàn giao',
}
// Keep accents and case until after identifying standalone option letters.
// Lowercase alternatives still make “phương án b hay a” ambiguous.
export function namedOption(raw) {
  return namedOptions(raw).option
}

export function namedOptions(raw) {
  const text = raw.normalize('NFC').replace(/\s+/gu, ' ')
  const keys = new Set()
  for (const match of text.matchAll(/(?<![\p{L}\p{N}])[abc](?![\p{L}\p{N}])/giu)) {
    const before = text.slice(0, match.index).toLowerCase()
    const letter = match[0]
    const named = /(?<!\p{L})(?:phương án|phuong an|pa|bản) $/u.test(before)
    const alternative = /(?:\b(?:hay|hoặc|hoac|và|va|với|voi|là|la|còn|con) |[abc] *[,/] *)$/u.test(before)
    if (letter === 'a' && /(?:cac|nhung) phuong an $/.test(before)) continue
    if (named || letter === letter.toUpperCase() || (alternative && keys.size)) keys.add(letter.toUpperCase())
  }
  return { hasOption: keys.size > 0, option: keys.size === 1 ? [...keys][0] : null }
}

// Detail responses carry validity flags. A stopped run can still have usable output.
export function validOptions(plan) {
  if (!['done', 'stopped'].includes(plan?.state) || !Array.isArray(plan.options)) return []
  return plan.options.filter(o => o?.valid === true && ['A', 'B', 'C'].includes(o.key))
}

const states = { queued: 'đang chờ', running: 'đang chạy', done: 'đã xong', stopped: 'đã dừng', failed: 'thất bại' }
const fallback = ['product', 'workflow', 'options', 'bot']
const unknown = 'Mình chưa có thông tin chắc chắn về phần này, nên không đoán. Bạn xem các mục mình giải thích được bên dưới.'

function limits({ table_len, max_sets, max_plies }) {
  if (table_len !== null && (!Number.isFinite(table_len) || table_len <= 0)) return
  if (![max_sets, max_plies].every(n => n === null || (Number.isSafeInteger(n) && n > 0))) return
  const table = table_len === null ? 'tự động' : vi(table_len / 1000) + ' m'
  const sets = max_sets === null ? 'số bộ tự động' : vi(max_sets) + ' bộ'
  const plies = max_plies === null ? 'số lớp tự động' : vi(max_plies) + ' lớp'
  return `bàn cắt ${table}, ${sets}, ${plies}`
}

const live = {
  efficiency: n => Number.isFinite(n) && n >= 0 && n <= 100 && 'hiệu suất ' + vi(n, 2) + '%',
  total_m: n => Number.isFinite(n) && n >= 0 && 'tổng lượng vải ' + vi(n, 2) + ' m',
  markers: n => Number.isSafeInteger(n) && n >= 0 && vi(n) + ' sơ đồ',
  spreads: n => Number.isSafeInteger(n) && n >= 0 && vi(n) + ' bàn trải',
  limits,
  best: key => ['A', 'B', 'C'].includes(key) && 'phương án ít vải nhất là ' + key,
  state: state => typeof state === 'string' && Object.hasOwn(states, state) && states[state],
}

// Validate once per server. A partial catalog could expose broken links or an invalid model enum.
export function loadKnowledge(file = new URL('./knowledge.json', import.meta.url)) {
  try {
    const { topics } = JSON.parse(readFileSync(file, 'utf8'))
    const index = new Map(topics.map(t => [t.id, t]))
    const text = value => typeof value === 'string' && value.trim().length > 0
    if (!index.size || index.size !== topics.length || !topics.every(t =>
      text(t.id) && text(t.group) && text(t.name) && Array.isArray(t.asks) && t.asks.every(text) &&
      text(t.answer) && [...t.answer].length <= 400 &&
      Array.isArray(t.related) && t.related.every(id => index.has(id)) &&
      (t.tab === null || (text(t.tab) && Object.hasOwn(tabs, t.tab))) &&
      (t.live === null || (text(t.live) && Object.hasOwn(live, t.live))))) {
      throw new Error('Invalid catalog')
    }
    return index
  } catch {
    console.error('NPC-Bot: knowledge.json missing or invalid, topic lookup disabled.')
    return new Map()
  }
}

export function explain(index, ids, plan) {
  const selected = [...new Set(ids)].slice(0, 2).map(id => index.get(id)).filter(Boolean)
  const links = selected.length ? selected.flatMap(t => t.related) : fallback
  const related = [...new Set(links)].map(id => index.get(id))
    .filter(t => t && !selected.includes(t)).slice(0, 4)
  const facts = []
  for (const key of new Set(selected.map(t => t.live))) {
    if (!key || plan?.[key] == null) continue
    const value = live[key](plan[key])
    if (value) facts.push('Kế hoạch đang chọn: ' + value + '.')
  }
  const ref = ({ id, name }) => ({ id, name })
  return {
    intent: 'explain', message: selected.map(t => t.answer).join('\n\n') || unknown,
    topics: selected.map(ref), related: related.map(ref), facts, tab: selected[0]?.tab ?? null,
    current: null, base: null, scenarios: [], notes: [], reason: null,
  }
}
