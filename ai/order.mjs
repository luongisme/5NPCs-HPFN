import { normalize, plain, scan } from './numbers.mjs'

const widthQuestion = 'Bạn muốn khổ vải thành bao nhiêu?'
const quantityQuestion = 'Bạn cho mình biết từng cỡ và số lượng muốn đặt nhé.'
export const mixedOrder = 'Mình làm từng việc nhé. Bạn muốn đổi đơn hàng trước hay đổi thiết lập trước?'
const scales = { mm: 1, ly: 1, li: 1, cm: 10, phan: 10, m: 1000, met: 1000 }
const standard = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '2XL', '3XL']
const relative = /^(them|tang|cong|bot|giam|tru)$/
const target = /^(thanh|con|len|xuong|la|sang|→|->)$/

export function validOrder(value) {
  if (!Number.isFinite(value?.width) || value.width <= 0 || !Array.isArray(value.order) ||
      !value.order.length || value.order.length > 100) return false
  const seen = new Set()
  for (const row of value.order) {
    if (typeof row?.size !== 'string' || !row.size.trim() || [...row.size].length > 40 ||
        !Number.isSafeInteger(row.quantity) || row.quantity <= 0) return false
    const key = normalize(row.size)
    if (seen.has(key)) return false
    seen.add(key)
  }
  return true
}

// Keep the raw number separate from its unit. In a list “M” can be a size.
// Only the current turn supplies tokens. Every token must belong to a checked edit.
function tokenize(source, order) {
  const { text, goals } = source
  const names = new Map([...standard, ...order.map(row => row.size)].map(size => [normalize(size), size]))
  const keys = [...names.keys()].filter(k => !/^\d+(?:[.,]\d+)?$/.test(k)).sort((a, b) => b.length - a.length)
  // Isolate “M” and “cái” so scan keeps “giảm hai mươi M” and “một cái”.
  // Preserve offsets for matching a fabric goal after removing the width.
  const masked = text.replace(/(?<!\p{L})(?:m|cái)(?![\p{L}\d])/gu, part => '#'.repeat(part.length))
  const numbers = masked === text ? source : scan(masked)
  const words = new Map(numbers.mentions.filter(m => !/^\d/.test(m.number)).map(m => [m.start, m.number]))
  const tokens = []
  for (let i = 0; i < text.length;) {
    const rest = text.slice(i)
    const name = keys.find(k => rest.startsWith(k) && !/^[\p{L}\d]/u.test(rest.slice(k.length)))
    const number = words.get(i)
    const raw = name ?? number ?? rest.match(/^(?:\d+m\d+|\d+(?:\.\d{3}){2,}|\d+(?:[.,]\d+)?|\p{L}+|->|.)/u)[0]
    i += raw.length
    if (raw === ' ') continue
    const word = plain(raw)
    if (name) tokens.push({ word, size: names.get(name) })
    else if (/^\d/.test(raw) && /^(co|size)$/.test(tokens.at(-1)?.word)) {
      tokens.push({ word, size: names.get(raw) ?? (/[.,]/.test(raw) ? undefined : raw) }) // “38,40” is two sizes
    } else if (number && word !== 'khong') {
      tokens.push({ word, value: scan(number).mentions[0]?.value })
    } else if (/^\d/.test(raw)) {
      const grouped = /^\d{1,3}(?:\.\d{3})+$/.test(raw)
      tokens.push({ word, value: Number(grouped ? raw.replaceAll('.', '') : raw.replace(/[m,]/, '.')) })
    } else tokens.push({ word: raw === 'nữa' ? ',' : word }) // “nửa” is a half, not a filler
    if (goals.some(g => g.amountStart === i - raw.length)) tokens.at(-1).goal = true
  }
  return tokens
}

function readWidth(tokens) {
  let start = tokens.findIndex(t => t.word === 'kho')
  if (start < 0) return { width: null }
  let i = start + 1
  if (tokens[i]?.word === 'vai') i++
  if (tokens[i]?.word === 'doi') i++
  if (tokens[i]?.word === 'rong') i++
  if (tokens[i]?.word === 'moi') i++
  if (tokens[i]?.word === ':') i++
  while (start && (relative.test(tokens[start - 1].word) || /^(doi|thay)$/.test(tokens[start - 1].word))) start--
  const delta = relative.test(tokens[start]?.word) || relative.test(tokens[i]?.word)
  if (relative.test(tokens[i]?.word)) i++
  if (delta && !target.test(tokens[i]?.word) && tokens[i]?.word !== 'tu') return { question: widthQuestion }

  function measure() {
    const token = tokens[i++]
    if (token?.value == null) return
    const unit = tokens[i]?.word
    let n = token.value
    let scale
    if (/^\d+m/.test(token.word)) scale = 1000
    else if (Object.hasOwn(scales, unit)) {
      scale = scales[unit]
      if (scale === 1000 && /^\d+\.\d{3}$/.test(token.word)) n = Number(token.word)
      i++
    } else if (n >= 0.5 && n <= 4) scale = 1000
    else if (n >= 50 && n <= 400) scale = 10
    else if (n >= 500 && n <= 4000) scale = 1
    else return
    const mm = Number((n * scale).toPrecision(15))
    if (mm >= 500 && mm <= 4000) return mm
  }

  if (tokens[i]?.word === 'tu') {
    i++
    if (!measure() || !target.test(tokens[i]?.word)) return { question: widthQuestion }
  }
  if (target.test(tokens[i]?.word)) i++
  const width = measure()
  if (!width) return { question: widthQuestion }
  if (tokens[i]?.word === 'thi' && tokens[i + 1]?.word === 'lam' && tokens[i + 2]?.word === 'sao') i += 3
  tokens.splice(start, i - start, { word: ',' })
  return { width }
}

function quantities(tokens, order) {
  const failed = { question: quantityQuestion }
  const original = new Map(order.map(row => [row.size, row.quantity]))
  const counts = new Map(original)
  const seen = new Set()
  let replace = false, op = 'set', ambiguousM = false, i = 0
  const take = pattern => {
    if (!pattern.test(tokens[i]?.word)) return false
    i++
    return true
  }
  function operation(previous) {
    while (relative.test(tokens[i]?.word) || target.test(tokens[i]?.word)) {
      const verb = tokens[i++].word
      op = target.test(verb) ? 'set' : /^(them|tang|cong)$/.test(verb) ? 'add' : 'subtract'
      if (previous && op !== 'set' && op !== previous) return null
      previous = op
    }
    return previous
  }
  while (i < tokens.length) {
    if (take(/^(,|[.;!?]|va|voi|roi|neu|thi|sao|nhe|giup|minh|toi|cho|vao|don|hang|lai|muon|xin|khach|so|luong)$/) ||
        (tokens[i + 1]?.word === 'chi' && take(/^moi$/))) continue
    if (take(/^dat$/)) {
      op = 'set'
      continue
    }
    const only = take(/^chi$/)
    if (only && !take(/^(cat|lam|con)$/)) return failed
    const change = take(/^doi$/)
    if (change) {
      take(/^don$/)
      op = 'set'
    }
    const list = (change && tokens[i]?.word === 'thanh') || tokens[i]?.word === 'sang'
    const remove = take(/^(bo|xoa|khong)$/)
    if (remove && tokens[i - 1].word === 'khong' && !take(/^lam$/)) return failed
    const verb = remove ? 'set' : operation()
    if (verb === null) return failed
    if (take(/^so$/) && !take(/^(luong|ao|cai)$/)) return failed
    const first = tokens[i]
    const numberFirst = first?.value != null
    if (only || (list && numberFirst)) {
      if (seen.size || remove) return failed
      replace = true
      counts.clear()
    }
    if (numberFirst) i++
    const clothing = take(/^(ao|cai|chiec|quan)$/)
    const label = take(/^(co|size)$/)
    const size = tokens[i++]?.size
    if (!size || seen.has(size)) return failed
    seen.add(size)
    if (remove) {
      if (numberFirst || !counts.delete(size)) return failed
      op = 'set'
      continue
    }
    if (numberFirst && normalize(size) === 'm' && !label && !clothing) ambiguousM = true
    if (!numberFirst) {
      take(/^:$/)
      if (operation(verb) === null) return failed
    }
    const amount = numberFirst ? first : tokens[i++]
    const n = amount?.value
    if (!Number.isSafeInteger(n) || n <= 0) return failed
    if (/^\d/.test(amount.word) && !/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(amount.word)) return failed
    take(/^(ao|cai|chiec|quan)$/)
    if (replace && op !== 'set') return failed
    const old = original.get(size) ?? 0
    const quantity = op === 'set' ? n : op === 'add' ? old + n : old - n
    if (quantity <= 0 || quantity > 1000000) return failed
    counts.set(size, quantity)
  }
  if (!counts.size || counts.size > 100 || (ambiguousM && seen.size === 1)) return failed
  const changed = counts.size !== original.size || [...counts].some(([size, n]) => original.get(size) !== n)
  return { replace, order: changed ? [...counts].map(([size, quantity]) => ({ size, quantity })) : null }
}

export function readOrderChange(raw, before) {
  const text = normalize(raw)
  const folded = plain(text)
  if (/\b(?:so do|ty le|ti le)\b/.test(folded)) {
    return { question: 'Mình đổi được số lượng đặt của đơn, không đặt được tỷ lệ của một sơ đồ.' }
  }
  const source = scan(text)
  if (/\b(?:ban cat|ban trai|lop|gioi han|thiet lap|che do|chieu|huong|xoay|tu do|nhung|tuyet|vai tron|gia|tien|dong|vnd|tiet kiem|muc tieu|duoi|ton vai|it vai)\b|[%₫]|\d ?k\b/.test(folded) ||
      /(?<!\p{L})(?:bàn|bộ|ban|bo(?! (?:co|size)))(?!\p{L})/u.test(text) || source.prices.length) {
    return { question: mixedOrder }
  }
  if (/\b(?:dung|hoac|hay)\b/.test(folded)) return { question: /\bkho\b/.test(folded) ? widthQuestion : quantityQuestion }
  const tokens = tokenize(source, before.order)
  const measured = readWidth(tokens)
  if (measured.question) return measured
  // “giảm 20 M, 10 L” is a size list. A trailing goal in metres is a separate task.
  if (tokens.some((t, i) => t.word === 'met' || t.word === 'vai' ||
      (t.goal && !tokens.slice(i + 2).some(next => next.size)))) return { question: mixedOrder }
  const parsed = quantities(tokens, before.order)
  if (parsed.question) return parsed
  const width = measured.width === before.width ? null : measured.width
  const order = parsed.order
  if (!width && !order) return { question: 'Đơn vẫn như cũ. Bạn muốn đổi gì?' }
  const changes = []
  if (width) changes.push('khổ vải còn ' + width + ' mm')
  if (order) {
    const total = order.reduce((sum, row) => sum + row.quantity, 0)
    changes.push('số lượng đặt thành ' + total + ' sản phẩm')
  }
  const detail = !order ? ', số lượng các cỡ giữ nguyên.'
    : parsed.replace ? '. Đơn mới chỉ gồm các cỡ này.' : '. Các cỡ khác giữ nguyên.'
  const message = 'Mình đổi ' + changes.join(' và ') + detail
  return { message, change: { width, order }, before, after: { width: width ?? before.width, order: order ?? before.order } }
}
