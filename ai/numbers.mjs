export const normalize = s => s.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').trim()
export const vi = (n, minimumFractionDigits = 0) => n.toLocaleString('vi-VN', {
  minimumFractionDigits, maximumFractionDigits: minimumFractionDigits || 12,
})

export const moneyText = n => Math.abs(n) >= 1e6
  ? vi(Math.abs(n) / 1e6, 1) + ' triệu đồng' : vi(Math.round(Math.abs(n))) + ' đồng'

const digits = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín']
const ones = digits.slice(1).join('|')
const tens = `(?:mười|(?:${digits.slice(2).join('|')}) mươi)`
const pair = `(?:${tens}(?: (?:${ones}|mốt|tư|lăm))?|${ones})`
const group = `(?:(?:${ones}|không) trăm(?: (?:(?:lẻ|linh) )?${pair})?|${pair})`
const words = `(?<!\\p{L})(?:${group}(?: (?:nghìn|ngàn)(?: ${group})?)?|không(?! (?:quá|có|được|xoay|phải vải|(?:(?:co|phải|phai) )?(?:(?:vải|vai) )?(?:tuyết|tuyet|nhung))))(?!\\p{L})`
const expression = new RegExp(
  `(?<sign>[+−-] ?|âm )?(?<number>\\d+m\\d+|\\d+(?:[.,]\\d+)?|${words})` +
  `(?: ?(?<unit>mm|ly|li|cm|phân|mét|met|thước|m|bộ|bo|lớp|lop)(?!\\p{L}))?(?<half> rưỡi)?`, 'gu')
const scale = { mm: 1, ly: 1, li: 1, cm: 10, phân: 10, mét: 1000, met: 1000, thước: 1000, m: 1000 }
const counts = { bộ: 'max_sets', bo: 'max_sets', lớp: 'max_plies', lop: 'max_plies' }
const other = /^ ?(?:°|(?:sơ đồ|bàn trải|chiều|chieu|lần|lượt|phương án|phút|giây|cách|độ)(?!\p{L}))/u
const fieldBefore = /(?<!\p{L})(?:(?:số|so) (bộ|bo|lớp|lop)|(?:bàn|ban)(?: cắt| cat)?(?: dài| dai)?)(?: là| la)? ?$/u

const more = '(?:thêm|tăng|cộng)', less = '(?:bớt|giảm|trừ)'
const either = new RegExp(`(?<!\\p{L})(?:${more} (?:hay|hoặc)(?: là)? ${less}|${less} (?:hay|hoặc)(?: là)? ${more})(?!\\p{L})`, 'u')

function operation(before, after) {
  if (/(?<!\p{L})(thành|lên|xuống|còn|tới|đến)(?!\p{L})/u.test(before)) return 'set'
  if (/(?<!\p{L})(bớt|giảm|trừ|ngắn hơn|ít hơn)(?!\p{L})/u.test(before) ||
      /^ bớt(?!\p{L})/u.test(after)) return 'subtract'
  return /(?<!\p{L})(thêm|tăng|cộng|dài hơn|nhiều hơn)(?!\p{L})/u.test(before) ||
    /^ (hơn|nữa|thêm)(?!\p{L})/u.test(after) ? 'add' : 'set'
}

function wordValue(number) {
  let total = 0, value = 0
  for (const word of number.split(' ')) {
    if (word === 'nghìn' || word === 'ngàn') {
      total = value * 1000
      value = 0
    } else if (word === 'trăm') value *= 100
    else if (word === 'mươi') value += value % 10 * 9
    else value += { mười: 10, mốt: 1, tư: 4, lăm: 5, lẻ: 0, linh: 0 }[word] ?? digits.indexOf(word)
  }
  return total + value
}

const dotted = /^\d+\.\d{3}$/

function valueOf({ number, sign, half, unit, kind }) {
  const thousands = dotted.test(number) && (unit ? scale[unit] === 1 : !kind || kind === 'table_len')
  let value = /^\d/.test(number)
    ? Number(thousands ? number.replace('.', '') : number.replace(/[m,]/, '.'))
    : wordValue(number)
  if (half) value += 0.5
  if (sign && !sign.startsWith('+')) value = -value
  return Number((value * (scale[unit] ?? 1)).toPrecision(15))
}

export const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
const goalCue = /\b(duoi|xuong|con|khong qua|toi da|tiet kiem|bot|giam|(?<!so |tu )do)\b/g
const goalWords = ['tốn', 'hao', 'được', 'thêm', 'khoảng', 'độ', 'tầm', 'chừng', 'cỡ', 'ít nhất', 'tối thiểu', 'tổng',
  'lượng', 'vải', 'mức', 'còn', 'xuống', 'dưới', 'đến', 'tới', 'là', 'mất', 'đi', 'hơn', 'không quá', 'tối đa']
const goalGap = new RegExp('^(?: (?:' + goalWords.flatMap(w => [w, plain(w)]).join('|') + '))* ?$')
const clauseBoundary = /[;!?]|(?<!\d)[,.]|[,.](?!\d)|\b(?:va|roi|hay|hoac|de)\b/g

// Same offsets as NFC Vietnamese. Keep the metre suffix out of the amount,
// especially “nghìn một mét”, where the settings grammar would consume một.
const pricePlaces = { nghin: 3, ngan: 3, k: 3, trieu: 6, tr: 6 }
const priceUnit = /(\/ ?|\b(?:(?:theo|cho mot|moi mot|moi|mot) |1 ?)(?=\p{L})(?!(?:chut|phuong an|bo|so do|marker)\b))[\p{L}\p{N}^]*/gu
const metreWords = ['vải', 'giá', 'là', 'dài']
const barePriceWords = ['vải', 'giá', 'là', 'có', 'khoảng', 'tầm', 'cỡ']
const [metreGap, bareGap] = [metreWords, barePriceWords].map(words =>
  new RegExp('^(?:(?:' + words.flatMap(w => [w, plain(w)]).join('|') + ')(?= |:|$) *|: *)*$'))
const priceTail = /^(?:(?:vai|dai) )*(?:$|vai$|dai$|(?:thi|tinh|chon|nen|het|ton|bao nhieu|tiet kiem|do|(?:ba|3) phuong an|phuong an|den|toi|mot chut|(?:mot|moi) (?:bo|so do|marker|phuong an))\b)/
const pricePattern = new RegExp(
  String.raw`(?:(?<negative>[-−] ?|(?<!\p{L})am )|(?<![\p{L}\d]))(?<value>\d+(?:\.\d{3})*(?:,\d+)?|${plain(group)}) ?` +
  String.raw`(?:(?<unit>${Object.keys(pricePlaces).join('|')})(?<half> ruoi)?|(?=dong|vnd|d|₫|/ ?\p{L}))` +
  String.raw`(?: ?(?<currency>dong|vnd|d|₫))?(?!\p{L})` +
  String.raw`(?<continued> ?(?!(?:ba|3) phuong an\b|(?:1 ?|mot )\p{L})(?:\d+|(?:ruoi|${plain(group)})(?!\p{L})))?`, 'gu')
const priceCue = /\b(?:vai|gia|(?<!uu )tien)\b/
const settingUnit = new RegExp(`^ ?(?:${Object.keys({ ...scale, ...counts }).map(plain).join('|')})\\b`)
const tensDigits = digits.slice(2).map(plain)
const priceWords = Object.fromEntries([...digits, 'mười', 'trăm', 'lẻ', 'linh', 'tư', 'lăm'].map(w => [plain(w), w]))

function foldedValue(value) {
  const words = value.split(' ').map((w, i, all) =>
    w === 'muoi' && tensDigits.includes(all[i - 1]) ? 'mươi' : priceWords[w])
  return wordValue(words.join(' '))
}

export const validFabricPrice = amount => Number.isInteger(amount) && amount >= 1000 && amount <= 100000000

function dong({ value, unit, negative, half, continued }) {
  if (negative || continued) return null
  const places = pricePlaces[unit] ?? 0
  let amount
  if (/^\d/.test(value)) {
    const [integer, fraction = ''] = value.replaceAll('.', '').split(',')
    if (/[1-9]/.test(fraction.slice(places))) return null
    amount = Number(integer + fraction.slice(0, places).padEnd(places, '0'))
  } else {
    amount = foldedValue(value) * 10 ** places
  }
  if (half) amount += 10 ** places / 2
  return validFabricPrice(amount) ? amount : null
}

const dollars = /(?<![\p{L}\d.,−-])(?:(?:us)?\$ ?(?<prefix>\d+(?:[.,]\d+)?)|(?<suffix>\d+(?:[.,]\d+)?) ?(?:đô(?: la)?|usd|\$))(?![\p{L}\d]|[.,]\d)/gu

function priceSpans(raw, cost) {
  const spans = []
  const text = plain(raw)
  const cue = cost || priceCue.test(text)
  const usd = cost ? [...raw.matchAll(dollars)] : []
  // Reserve the prefix and value together so "$5/m" is not also read as 5 đồng/m.
  const local = mask(text, usd.map(m => ({ start: m.index, end: m.index + m[0].length })))
  const amounts = [...local.matchAll(pricePattern), ...usd].sort((a, b) => a.index - b.index)
  if (!amounts.length) return spans
  // Keep the “1” of “1 triệu” and the slashes in A/B/C out of unit detection.
  const context = mask(text, amounts.map(m => ({ start: m.index, end: m.index + m[0].length })))
    .replace(/\ba *\/ *b *\/ *c\b/g, s => ' '.repeat(s.length))
  const hasUnit = context.search(priceUnit) !== -1
  for (const match of amounts) {
    const before = context.slice(0, match.index)
    const { unit, currency, half, continued } = match.groups
    const amountEnd = match.index + match[0].length
    let start = match.index, end = amountEnd
    const parts = before.split(clauseBoundary)
    const left = parts.at(-1), right = context.slice(end).split(clauseBoundary)[0]
    const leftStart = match.index - left.length
    const previous = parts.at(-2) ?? ''
    let unsupported = false
    // A valid suffix cannot cancel a different denominator in either clause.
    for (const [side, part, offset] of [
      ['previous', previous, before.lastIndexOf(previous, leftStart - 1)],
      ['left', left, leftStart], ['right', right, amountEnd],
    ]) {
      for (const marker of part.matchAll(priceUnit)) {
        const pos = offset + marker.index, stop = pos + marker[0].length
        const lead = part.slice(0, marker.index)
        const tail = part.slice(marker.index + marker[0].length).trim()
        const metre = /^(?:m|met|mét)$/.test(raw.slice(pos + marker[1].length, stop))
        if (side === 'left') {
          // A table or goal command owns its own “1 mét” or “1m50”.
          const command = [...lead.matchAll(goalCue)].at(-1)
          const operand = (metre && /^(?:mot|1)/.test(marker[1])) || /^1m\d+$/.test(marker[0])
          if (operand && (/\bban(?: cat)?(?: dai)?(?: la)? $/.test(lead) ||
              (command && goalGap.test(lead.slice(command.index + command[0].length))))) continue
          if (metreGap.test(raw.slice(stop, match.index).trim())) start = pos
          else unsupported = true
        } else if (side === 'right') {
          if (metreGap.test(raw.slice(amountEnd, pos).trim())) end = stop
          else unsupported = true
          if (!priceTail.test(tail)) unsupported = true
        } else if (!metreGap.test(tail) && !priceTail.test(tail)) unsupported = true
        if (!metre) unsupported = true
      }
    }
    const per = start < match.index || end > amountEnd
    const dollar = match.groups.prefix ?? match.groups.suffix
    if (dollar) {
      const value = Number(dollar.replace(',', '.'))
      const negative = /(?:[-−]|\bam) *$/.test(left)
      const unclosed = !per && !priceTail.test(right.trim())
      spans.push({ start, end, value, usd: true, unclosed,
        unsupported: unsupported || negative || !Number.isFinite(value) || value <= 0 })
      continue
    }
    if (!currency && !/^ ?\//.test(right)) {
      if (unit === 'k' ? /\bban ?$/.test(before) : /\bban(?: cat)?(?: dai)?(?: la)? ?$/.test(before)) continue
      if (unit !== 'k' && unit !== 'tr') {
        if (!per && settingUnit.test(text.slice(end))) continue
        const continuation = continued && (unit === 'trieu' || /\d/.test(continued))
        if (!cue && !per && !unsupported && !half && !continuation) continue
      }
    }
    const anchor = left.match(priceCue)
    const bare = anchor ? bareGap.test(raw.slice(leftStart + anchor.index + anchor[0].length, match.index).trim()) :
      /^(?:ban(?: dai)?)?$/.test(left.trim())
    const unclosed = !per && (hasUnit || (!cost && !bare) || !priceTail.test(right.trim()))
    spans.push({ start, end, value: dong(match.groups), unsupported, unclosed, shorthand: !per && !currency })
  }
  return spans
}

const foreignCurrency = /(?!₫)\p{Sc}|(?:^|[^a-z])(?:usd|eur|euro|dollars?|(?<!so )do la|cny|rmb|jpy|yen|gbp|thb|baht|kip|riel|won|aud|cad)(?![a-z])/u

// Exclude only the non-price operands before looking for a metre denominator.
// A punctuation mark can end an order code, but not split a decimal price.
const orderCode = /(?<!\p{L})(?:đơn|don) \d+(?![\p{L}\p{N}]|[.,]\d)/gu
const optionCount = /(?<![\p{L}\p{N}])(?:[123]|một|mot|hai|ba) (?:phương án|phuong an)(?!\p{L})/gu
const product = /(?<!\p{L})(?:mỗi|một|moi|mot) (?:áo|ao|sản phẩm|san pham|bộ|bo|chiếc|chiec|cái|cai|quần|quan)(?!\p{L})/gu
const profitStart = / (?=(?:(?:có|co) )?(?:lời|loi|lỗ|lo|lãi|lai|lợi nhuận|loi nhuan)(?!\p{L}))/gu
const numberWords = [...digits, 'mốt', 'tư', 'lăm', 'bẩy', 'mười', 'mươi', 'chục', 'trăm',
  'nghìn', 'ngàn', 'triệu', 'tỷ', 'tỉ', 'rưỡi', 'nửa', 'đôi', 'vạn', 'tá']
export const numberWord = new RegExp('(?<!\\p{L})(?:' + numberWords.flatMap(w => [w, plain(w)]).join('|') + ')(?!\\p{L})', 'u')

const priceChange = /\b(?<direction>tang(?: them)?|len them|dat them|giam(?: di)?|re hon) $/
// Any change word that no price rule used makes the question unclear. Only the
// option name “Trừ lùi” and savings words are exempt, “đạt” is removed below.
const unclearChange = /\b(?:tang|giam|len|xuong|dat|re|(?<!npc-)bot|tru(?! lui\b)|nhich|(?<!loi |lai |kiem |duoc )them|cao hon|thap hon|mac hon|cong them|phan tram)\b|[%+−]/
// A relative change counts only when the words beside it name the fabric price.
const fabricBefore = /(?<!\b(?:kho|luong|met|so|cay|cuon|cat|trai|may|ty|bao|danh) )\b(?:gia(?: mua)?(?: vai)?|vai)(?: (?:nay|do|hien tai|mot met|moi met|se|bi|ma))* $/
const fabricAfter = /^ *(?:cho |ve )?(?:(?:tien|chi phi) vai|gia(?: mua)?(?: vai)?|vai)(?= *(?:[,?.!]|$|thi\b))/
const otherCost = /\b(?:cat|trai|cong|luong|gia ban|ty gia|chi phi(?! vai))\b/

function unconsumedPrice(rest) {
  const currency = /(?<!\p{L})(?:đô|đ|d|vnd|tệ|bảng|xu|yên nhật|đồng|dong|k|tr)(?!\p{L})/u
  const denominator = /\b(?:kg|ky|yard|yd|cuon|cay|met vuong|per|pound)\b/
  const folded = plain(rest.replace(/(?<!\p{L})đạt(?!\p{L})/gu, '   '))
  return unclearChange.test(folded) || numberWord.test(rest) || foreignCurrency.test(folded) ||
    /[\p{N}₫]|(?<!\p{L})(?:cộng|cong)(?!\p{L}| (?:cắt|cat|trải|trai))/u.test(rest) ||
    currency.test(rest) || denominator.test(folded)
}

export function readCostPrice(text, saved, rate, quotePrice) {
  const input = normalize(text).replace(orderCode, ' ').replace(optionCount, ' ')
  // “5 USD mỗi áo” is a product price. “5 USD/m thì mỗi áo” asks about scope.
  const words = input.replace(product, (match, offset) =>
    /(?:usd|đô|\$|đồng|vnd|₫|đ|\d(?:k|tr)?|nghìn|ngàn) $/u.test(input.slice(0, offset)) ? match : ' ')
    .replace(profitStart, ' thì ')
    .replace(/(?<=(?:lãi|lai|lời|loi|lỗ|lo|vốn|von|nhuận|nhuan) )(?:không|khong)(?=(?: (?:ạ|a|bạn|ban|vậy|vay))?\s*(?:[?!.,]|$))/gu, ' ')
  const now = scan(words, 'cost')
  const percent = plain(now.text).match(/\b(\d+(?:[.,]\d+)?) ?(?:%|phan tram\b)/)
  const start = percent?.index ?? now.prices[0]?.start
  const before = plain(now.text.slice(0, start))
  const change = start == null ? null : before.match(priceChange)
  const target = !percent && start != null && before.match(/\b(?:(?:tang )?len|giam (?:xuong|con)|xuong) $/)
  const after = start == null ? '' : plain(now.text.slice(percent ? start + percent[0].length : now.prices[0].end))
  if (change && !fabricBefore.test(before.slice(0, change.index)) && !fabricAfter.test(after)) return null
  if (target && otherCost.test(before)) return null
  if (percent && (!change || now.prices.length || /^ *\//.test(now.text.slice(start + percent[0].length)))) return null
  const consumed = [...now.prices]
  if (change || target) consumed.push({ start: (change || target).index, end: start + (percent?.[0].length ?? 0) })
  const rest = mask(now.text, consumed)
  if (now.prices.length > 1 || unconsumedPrice(rest)) return null
  const base = saved ?? Math.round(quotePrice * rate)
  if (!now.prices.length && !percent) return { price: saved == null ? quotePrice : saved / rate }
  const { price } = readPrice({ ...now, text: rest })
  if (!percent && !price) return null
  if (!change) return { price: now.prices[0].usd ? price : price / rate }
  if (now.prices[0]?.usd) return null
  const delta = percent ? base * Number(percent[1].replace(',', '.')) / 100 : price
  const decrease = /^(?:giam|re)/.test(change.groups.direction)
  const adjusted = Math.round(base + (decrease ? -delta : delta))
  return validFabricPrice(adjusted) && adjusted !== base ? { price: adjusted / rate, base } : null
}

export function readPrice({ text, prices, remaining, mentions, extraNumber }, saved) {
  if (prices.some(p => p.unsupported) ||
      foreignCurrency.test(remaining) || /(?<!\p{L})đô(?!\p{L})/u.test(text)) {
    return { question: 'Mình chỉ tính được giá theo đồng cho một mét vải.' }
  }
  const price = prices[0]?.value ?? null
  // A comma list of shorthand amounts still needs an explicit unit.
  const list = prices.some((p, i) => i && p.shorthand && remaining.slice(prices[i - 1].end, p.start).trim() === ',')
  if (!list && price && prices.some(p => p.value && p.value !== price)) {
    return { question: 'Mình thấy hơn một giá vải. Bạn chọn một giá giúp mình nhé.' }
  }
  const unused = mentions.some(m => !['ba', '3'].includes(m.number) || !/^ phuong an\b/.test(remaining.slice(m.end)))
  if ((saved !== undefined && unconsumedPrice(mask(text, prices))) ||
      unused || extraNumber || list || prices.some(p => p.unclosed || !price || p.value !== price) ||
      prices.some((p, i) => i && /^ *(?:[-−–—~]|den|toi) *$/.test(remaining.slice(prices[i - 1].end, p.start)))) {
    return { question: 'Bạn viết giá kèm đơn vị giúp mình, ví dụ 85 nghìn một mét.' }
  }
  if (!price && Number.isSafeInteger(saved) && saved > 0) return { price: saved }
  if (!price && /\b(?:(?<!uu )tien|gia vai|chi phi|bao nhieu dong)\b/.test(remaining)) {
    return { question: 'Bạn cho mình giá vải một mét nhé, ví dụ 85 nghìn một mét.' }
  }
  return { price }
}

const goalAmount = new RegExp(
  String.raw`(?<sign>[-−+] ?|\bam )?(?:(?<compact>\d+m\d+)\b|` +
  String.raw`(?<number>\d+(?:[.,]\d+)?|(?<!\p{L})${plain(group)}) ?(?<unit>%|phan tram\b|met\b|m\b))`, 'gu')

// Reserve the cue and the whole unit before the settings grammar can take
// “phần” for a length or the decimal in “0,5%” for a bare number.
function goalSpans(text, settingCommand) {
  const spans = []
  // “Bạn” addresses the bot, “bàn” names the table. Preserve offsets.
  const folded = plain(text.replaceAll('bạn', '   '))
  let offset = 0
  for (const clause of folded.split(clauseBoundary)) {
    const start = folded.indexOf(clause, offset)
    offset = start + clause.length
    let from = 0
    for (const match of clause.matchAll(goalAmount)) {
      const { sign, compact, unit } = match.groups
      const number = compact ?? match.groups.number
      const before = clause.slice(from, match.index)
      let cue, saving = false
      for (const candidate of before.matchAll(goalCue)) {
        if (candidate[1] === 'do') {
          const pos = start + from + candidate.index
          const original = text.slice(pos, pos + 2)
          if (original !== 'đỡ' && (original !== 'do' || cue)) continue
        }
        if (/^(?:tiet kiem|bot|giam|do)$/.test(candidate[1])) saving = true
        cue = candidate
      }
      if (!cue) continue
      if (cue[1] === 'con' && /^\s*con (?:cach|gi|nao|co)\b/.test(clause) &&
          !text.slice(start + from + cue.index).startsWith('còn cỡ ') &&
          !clause.slice(0, from + cue.index).trim()) continue
      const end = match.index + match[0].length
      const percent = unit === '%' || unit === 'phan tram'
      // Bind a length to its own noun. “Với bàn hiện tại” is context,
      // whereas “1 mét chiều dài bàn” measures the table itself.
      const prefix = clause.slice(0, match.index)
      const suffix = clause.slice(end)
      const tableBefore = /\b(?:ban|so do|marker)\b(?!.*\bvai\b)/.test(prefix) && !/^ vai\b/.test(suffix)
      const tableAfter = /^ (?:chieu dai )?(?:cua )?(?:ban|so do|marker)\b/.test(suffix)
      if (!percent && (tableBefore || tableAfter)) {
        from = end
        continue
      }
      // Bare table commands (“bớt 2 mét”) also have a settings reading.
      // This exception is never used for history or an explicit fabric goal.
      if (settingCommand && !percent && /^(?:bot|giam|khong qua|toi da)$/.test(before.trim()) &&
          !clause.slice(end).trim() && !/\b(?:vai|muc tieu|tim cach)\b/.test(folded)) continue
      const total = /^(?:duoi|xuong|con|khong qua|toi da)$/.test(cue[1])
      const kind = percent ? 'saving_percent' : total ? 'total' : 'saving_m'
      const gap = text.slice(start + from + cue.index + cue[0].length, start + match.index)
      const places = number.split(compact ? 'm' : /[.,]/)[1]?.length ?? 0
      const value = /^\d/.test(number) ? Number(number.replace(/[m,]/, '.')) : foldedValue(number)
      // “Tiết kiệm tối đa” caps the saving, “mỗi áo” is not the whole order.
      const other = (saving && /^(?:khong qua|toi da)$/.test(cue[1])) || (percent && tableAfter) ||
        /^ ?(?:vai )?(?:\/|(?:tren |cho )?moi\b|(?:tren|cho) mot\b)/.test(suffix)
      const invalid = other || !goalGap.test(gap) || (total && percent) || places > (percent ? 1 : 2) ||
        /^ ?(?:%|phan tram\b|met\b|m\b|vuong\b|ruoi\b|²)/.test(clause.slice(end))
      spans.push({ start: start + from + cue.index, cueLength: cue[0].length,
        amountStart: start + match.index, end: start + end, kind,
        value: sign && !sign.startsWith('+') ? -value : value, invalid })
      from = end
    }
  }
  return spans
}

function mask(text, spans) {
  for (const { start, end } of spans) {
    text = text.slice(0, start) + ' '.repeat(end - start) + text.slice(end)
  }
  return text
}

export function scan(raw, context) {
  const text = normalize(raw)
  const prices = priceSpans(text, context === 'cost')
  const unpriced = mask(text, prices)
  const goals = goalSpans(unpriced, context === 'setting')
  // Keep intervening words visible to the closed-number and mixed-task checks.
  let settings = mask(unpriced, goals.flatMap(g => [
    { start: g.start, end: g.start + g.cueLength }, { start: g.amountStart, end: g.end },
  ]))
  if (goals.length || /\b(?:vai|hoa van) (?:1|mot) (?:chieu|huong)\b/.test(plain(settings))) {
    settings = settings.replace(/(?<![\p{L}\d])(?:1|một|mot)(?= (?:chiều|chieu|hướng|huong)(?!\p{L}))/gu,
      token => ' '.repeat(token.length))
  }
  const mentions = []
  let extraNumber = false
  for (const match of settings.matchAll(expression)) {
    const start = match.index, end = start + match[0].length
    const m = { ...match.groups, start, end }
    const after = settings.slice(end)
    // “5m80 lớp” is either 5.8 m or 5 m and 80 plies. Ask.
    const glued = /^\d+m/.test(m.number) && !!m.unit
    if (/^\d+m/.test(m.number)) m.unit = 'm'
    if (!m.unit && m.number === 'không' && /^ *(?:[,.;:!?]|$)/.test(after)) continue
    if (!m.unit && m.number === 'một' && /^ trong(?!\p{L})/u.test(after)) continue
    if (prices.length && m.number === 'một' && /^ (?:chút|phương án|sơ đồ|marker)(?!\p{L})/u.test(after)) continue
    if (!m.unit && (other.test(after) || (m.number === 'một' &&
        /^ (chút|ít|tí|số|cái)(?!\p{L})/u.test(after)))) {
      if (!(['ba', '3'].includes(m.number) && /^ phương án(?!\p{L})/u.test(after))) extraNumber = true
      continue
    }
    const prev = mentions.at(-1)
    const before = settings.slice(prev?.end ?? 0, start)
    if (prev && !before.trim() && /^[-−]/.test(m.sign)) {
      m.range = true
      m.sign = ''
    }
    const field = before.match(fieldBefore)
    m.kind = m.unit ? counts[m.unit] ?? 'table_len' : field ? counts[field[1]] ?? 'table_len' : null
    if (m.kind === 'table_len' && scale[m.unit] === 1000) {
      const prefix = plain(settings.slice(0, start).replaceAll('bạn', '   ')).split(clauseBoundary).at(-1)
      const suffix = plain(after).split(clauseBoundary)[0]
      if (!/^ (?:chieu dai )?ban\b/.test(suffix) &&
          (/^ vai\b/.test(suffix) || (/\bvai\b/.test(prefix + suffix) && !/\bban\b(?!.*\bvai\b)/.test(prefix)))) {
        m.fabric = true
      }
    }
    m.value = valueOf(m)
    if (!m.unit) {
      const count = m.kind && m.kind !== 'table_len'
      m.unresolved = count ? dotted.test(m.number) : m.value < 1000 || m.value > 100000
    }
    if (glued) m.unresolved = m.glued = true
    if (either.test(before)) m.unresolved = true
    mentions.push(m)
  }
  // A trailing cue can belong to this operand only at the end of its clause.
  const boundary = /[,.;:!?]/
  for (const [i, m] of mentions.entries()) {
    const before = settings.slice(mentions[i - 1]?.end ?? 0, m.start).split(boundary).at(-1)
    const next = mentions[i + 1]
    const after = settings.slice(m.end, next?.start)
    m.op = operation(before, next && !boundary.test(after) ? '' : after)
  }
  return { text, raw, mentions, prices, goals, remaining: plain(settings), extraNumber }
}

export function locate(sources, quote, { optional = false } = {}) {
  const part = normalize(quote)
  const source = part && sources.find(s => s.text.includes(part))
  if (!source && optional) return
  if (!part) throw new Error('Empty quote')
  if (!source) throw new Error('Unknown quote')
  return { source, part }
}

// Keep the complete selected operand even when the quote starts mid-number or is long.
export function sourceWords(sources, quote, read) {
  const { source, part } = locate(sources, quote)
  const offset = read?.offset ?? source.text.indexOf(part)
  const m = read?.mention ?? source.mentions.find(t => t.start < offset + part.length && t.end > offset)
  const start = Math.min(offset, m?.start ?? offset)
  const end = Math.max(offset + part.length, m?.end ?? 0)
  const raw = source.raw.trim()
  let pos = 0, left = 0, number = 0
  for (const match of raw.matchAll(/\s+|\P{M}\p{M}*|\p{M}/gu)) {
    if (pos === start) left = match.index
    if (pos === m?.start) number = match.index
    pos += normalize(match[0]).length || 1
    const right = match.index + match[0].length
    if (pos === m?.end && [...raw.slice(left, right)].length > 40) return raw.slice(number, right)
    if (pos >= end) return [...raw.slice(left, right)].slice(0, 40).join('')
  }
  throw new Error('Unknown quote')
}

export function origin({ text, mentions }, m, current, used) {
  return m.kind && m.value === current && mentions.find(t => t.kind === m.kind) === m &&
    /(?<!\p{L})(đang|hiện|từ)(?!\p{L})[^,.;:!?]*$/u.test(text.slice(0, m.start)) &&
    used.some(t => t.kind === m.kind && t.start > m.start &&
      /→|->|(?<!\p{L})(thành|lên|xuống|sang|qua|còn)(?!\p{L})/u.test(text.slice(m.end, t.start)))
}

export function readNumber(sources, quote, field, current = null) {
  if (typeof sources[0] === 'string') sources = sources.map((s, i) => scan(s, i === 0 ? 'setting' : undefined))
  const [now, ...previous] = sources
  const { source, part } = locate(sources, quote)
  const question = { question: true }
  const candidates = source.mentions.filter(m => (source === now || !m.fabric) && (!m.kind || m.kind === field))
  if (source !== now) {
    const history = previous.flatMap(s => s.mentions).filter(m => !m.fabric)
    if (now.mentions.some(m => !m.kind || m.kind === field) ||
        history.some(m => !m.kind || (m.kind === field && m.unresolved)) ||
        new Set(history.filter(m => m.kind === field).map(m => m.op + ' ' + m.value)).size !== 1) return question
  }
  const whole = [], partial = []
  for (let i = source.text.indexOf(part); i >= 0; i = source.text.indexOf(part, i + 1)) {
    const end = i + part.length
    for (const m of candidates) {
      if (m.start >= end || m.end <= i) continue
      const group = m.start >= i && m.end <= end ? whole : partial
      group.push({ mention: m, offset: i })
    }
  }
  const hits = whole.length ? whole : partial
  const tokens = hits.map(t => t.mention)
  const first = hits.find(h => !origin(source, h.mention, current, tokens))
  if (!first) return question
  const { mention: m } = first
  if (!Number.isFinite(m.value) || tokens.some(t => !origin(source, t, current, [m]) &&
      (t.value !== m.value || t.kind !== m.kind || t.op !== m.op))) return question
  if (!m.kind && field !== 'table_len') return question
  if (m.unresolved) {
    if (field !== 'table_len') return question
    if (m.glued) {
      return { question: `Mình chưa rõ “${source.text.slice(m.start, m.end)}”. Bạn viết tách chiều dài bàn và số còn lại nhé.` }
    }
    return { question: 'Bạn muốn đặt chiều dài bàn là ' + vi(m.value) + ' mét phải không?' }
  }
  return { ...first, value: m.value, number: source.text.slice(m.start, m.end) }
}
