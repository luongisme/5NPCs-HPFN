import test from 'node:test'
import assert from 'node:assert/strict'
import { understand, understanding } from '../understand.mjs'

const current = { mode: 'one', limits: { max_sets: 4, max_plies: 60, table_len: 5000 } }
const sets = (quote, op = 'set', field = 'max_sets') => ({ field, quote, op, mode: null })
const table = (quote, op) => sets(quote, op, 'table_len')
const plies = quote => sets(quote, 'set', 'max_plies')

function reply(text, base, { intent = 'set', scenarios = [], history = [], limits = {} } = {}) {
  const previous = history.map(user => ({ user, bot: 'OK' }))
  const output = { intent, base, scenarios: scenarios.map(changes => ({ changes })) }
  const ai = { question: () => ({ call: (_, check) => check(output) }) }
  return understand(ai, { text, previous }, { ...current, limits: { ...current.limits, ...limits } })
}

for (const [text, change, value] of [
  ['tối đa bốn bộ', sets('bốn bộ'), 4],
  ['hai mươi tư lớp', plies('tư lớp'), 24],
  ['6 bộ một sơ đồ', sets('6 bộ một sơ đồ'), 6],
  ['bàn dài thêm 2 mét', table('2 mét', 'add'), 7000],
  ['số bộ là 7', sets('7'), 7],
  ['số lớp 60', plies('60'), 60],
  ['bàn 5000', table('5000'), 5000],
  ['bàn 5.000', table('5.000'), 5000],
  ['Thêm 2 bộ nữa', sets('2 bộ', 'add'), 6],
  ['5 mét hay 500 cm', table('500 cm'), 5000],
]) {
  test('unambiguous ' + text, async () => {
    assert.equal((await reply(text, [change])).base.limits[change.field], value)
  })
}

for (const [text, change] of [
  ['số bộ 0.005', sets('005')], ['số lớp 1.000', plies('1.000')],
  ['số bộ 1.000 hay 1 bộ', sets('1 bộ')],
  ['bàn 5 hay 5 mm', table('5 mm')], ['5 mm hay bàn 5', table('5 mm')],
  ['bỏ bàn 5', table('5', 'clear')],
]) {
  test('unresolved even when the value matches ' + text, async () => {
    const r = await reply(text, [change], { limits: { table_len: 5 } })
    assert.equal(r.intent, 'clarify')
    assert.equal(r.base, null)
  })
}

test('a bare length cannot match the comparison base or resolve a previous choice', async () => {
  const r = await reply('bàn 5 hay 7 mm', [], {
    intent: 'compare', scenarios: [[table('7 mm')]], limits: { table_len: 5 },
  })
  assert.equal(r.intent, 'clarify')
  const previous = await reply('như vậy', [table('5 mm')], { history: ['bàn 5 hay 5 mm'] })
  assert.equal(previous.intent, 'clarify')
})

test('three limits in a single sentence', async () => {
  const r = await reply('Bàn cắt 5 mét, tối đa 60 lớp, không quá 4 bộ',
    [table('5 mét'), plies('60 lớp'), sets('4 bộ')], { limits: { max_sets: 2, max_plies: 30, table_len: 3000 } })
  assert.deepEqual(r.base, current)
})

test('a retained relative scenario accounts for its operand', async () => {
  const r = await reply('Nếu bàn dài thêm 2 mét thì sao?', [], {
    intent: 'compare', scenarios: [[table('thêm 2 mét', 'add')]],
  })
  assert.equal(r.scenarios[0].settings.limits.table_len, 7000)
})

for (const [text, quote] of [
  ['Tư vấn giúp tôi', 'Tư'], ['Mốt này bán chạy', 'Mốt'], ['Lăm', 'Lăm'],
  ['6 bộ một sơ đồ', 'một'], ['mỗi bộ một chiều', 'một'], ['2 phương án', '2'],
  ['3 phút', '3'], ['2 lần', '2'], ['8 lớp', '8'], ['đặt 6', '6'],
]) {
  test('cannot set counts from ' + text, async () => {
    assert.equal((await reply(text, [sets(quote)])).intent, 'clarify')
  })
}

for (const link of ['đến', 'tới', '-', 'hoặc', 'hay', '~']) {
  test(`partial range with count unit and ${link}`, async () => {
    assert.equal((await reply(`6 bộ ${link} 8 bộ`, [sets('8 bộ')])).intent, 'clarify')
    assert.equal((await reply(`6 lớp ${link} 8 lớp`, [plies('6 lớp')])).intent, 'clarify')
  })
  test(`partial range with ${link}`, async () => {
    const text = `6 ${link} 8 mét`
    for (const part of ['6', '8 mét', text]) {
      assert.equal((await reply(text, [table(part)])).intent, 'clarify')
    }
  })
}

for (const [text, field, choices] of [
  ['6 bộ một sơ đồ hay 8 bộ', 'max_sets', /6 bộ hay 8 bộ/],
  ['6 hay là 8 bộ', 'max_sets', /6 bộ hay 8 bộ/],
  ['số bộ là 6 hay là 8', 'max_sets', /6 bộ hay 8 bộ/],
  ['4-6 bộ', 'max_sets', /4 bộ hay 6 bộ/],
  ['60 lớp hay 80 lớp', 'max_plies', /60 lớp hay 80 lớp/],
  ['bàn 5 mét hay là 7 mét', 'table_len', /5 mét hay 7 mét/],
  ['5 mét, không, 6 mét', 'table_len', /5 mét hay 6 mét/],
  ['Tăng thêm 2 mét thành 7 mét', 'table_len', /2 mét hay 7 mét/],
  ['Giảm 6 bộ xuống 5 bộ', 'max_sets', /6 bộ hay 5 bộ/],
]) {
  test('every substring and numeric operation must clarify ' + text, async () => {
    for (let i = 0; i < text.length; i++) {
      for (let j = i + 1; j <= text.length; j++) {
        const quote = text.slice(i, j)
        for (const op of ['set', 'add', 'subtract']) {
          const r = await reply(text, [sets(quote, op, field)])
          assert.equal(r.intent, 'clarify', op + ' ' + quote)
          assert.equal(r.base, null)
          assert.match(r.message, choices)
        }
      }
    }
  })
}

for (const prefix of ['Đang', 'Hiện', 'Hiện tại', 'Từ']) {
  test('marked origin ' + prefix, async () => {
    const text = prefix + ' 4 bộ, đổi thành 6 bộ'
    assert.equal((await reply(text, [sets('6 bộ')])).base.limits.max_sets, 6)
    assert.equal((await reply(text, [sets(text)])).base.limits.max_sets, 6)
    assert.equal((await reply(text, [sets('4 bộ')])).intent, 'clarify')
  })
}

test('only the first marked occurrence can be excluded, even for clear', async () => {
  for (const op of ['set', 'clear']) {
    const r = await reply('Đang 4 bộ, chọn 6 bộ hay 4 bộ?', [sets('6 bộ', op)])
    assert.equal(r.intent, 'clarify')
    assert.match(r.message, /4 bộ hay 6 bộ/)
  }
})

test('a missing operation cue keeps the original length unit', async () => {
  const r = await reply('Đặt bàn 200 cm', [table('200', 'add')])
  assert.equal(r.intent, 'clarify')
  assert.match(r.message, /200 cm/)
})

test('bare table choices do not become fractions of a metre', async () => {
  const r = await reply('bàn 5 hay 7', [table('7')])
  assert.equal(r.intent, 'clarify')
  assert.match(r.message, /5 hay 7/)
})

for (const text of ['6 bộ hay là 8 bộ?', 'Đang xem, 6 bộ hay 8 bộ', 'Đang 4 bộ, 6 bộ hay 8 bộ', 'Từ 4 bộ đến 8 bộ']) {
  test('no exception for ' + text, async () => {
    assert.equal((await reply(text, [sets('8 bộ')], { limits: { max_sets: 6 } })).intent, 'clarify')
  })
}

test('compare permits a marked current value replaced in the base', async () => {
  const r = await reply('Đang 4 bộ, chuyển thành 6 bộ, so với 8 bộ', [sets('6 bộ')], {
    intent: 'compare', scenarios: [[sets('8 bộ')]],
  })
  assert.equal(r.intent, 'compare')
})

test('compare accounts for a stated or unchanged base, and asks about an omitted value', async () => {
  const text = 'So sánh 6 bộ và 8 bộ'
  const options = { intent: 'compare', scenarios: [[sets('8 bộ')]] }
  for (const r of [await reply(text, [sets('6 bộ')], options),
    await reply(text, [], { ...options, limits: { max_sets: 6 } })]) {
    assert.equal(r.base.limits.max_sets, 6)
    assert.deepEqual(r.scenarios.map(s => s.settings.limits.max_sets), [8])
  }
  const missing = await reply(text, [], options)
  assert.equal(missing.intent, 'clarify')
  assert.equal(missing.message, 'Bạn muốn đặt số bộ là 6 bộ hay 8 bộ?')
  assert.deepEqual(missing.scenarios, [])
})

for (const intent of ['compare', 'find']) {
  test(intent + ' checks every field after limiting results', async () => {
    const scenarios = [[sets('6 bộ')], [sets('8 bộ')], [table('7 m')], [table('9 m')]]
    const r = await reply('So sánh 6 bộ, 8 bộ, bàn 7 m và 9 m', [], { intent, scenarios })
    assert.equal(r.intent, 'clarify')
    assert.match(r.message, intent === 'compare' ? /9 mét/ : /6 bộ/)
  })
  test(intent + ' detects leftover values after the third scenario', async () => {
    const scenarios = [2, 4, 8, 10].map(n => [sets(n + ' bộ')])
    const r = await reply('So sánh 2 bộ, 4 bộ, 8 bộ và 10 bộ', [], { intent, scenarios, limits: { max_sets: 5 } })
    assert.equal(r.intent, 'clarify')
    assert.match(r.message, /10 bộ/)
  })
}

test('find cannot count a filtered change to plies', async () => {
  const r = await reply('6 bộ, 80 lớp', [], { intent: 'find', scenarios: [[sets('6 bộ'), plies('80 lớp')]] })
  assert.equal(r.intent, 'clarify')
  assert.match(r.message, /6 bộ|80 lớp/)
})

for (const [op, cues, value] of [
  ['add', ['thêm', 'tăng', 'cộng', 'dài hơn', 'nhiều hơn'], 7000],
  ['subtract', ['bớt', 'giảm', 'trừ', 'ngắn hơn', 'ít hơn'], 3000],
]) {
  test(op + ' requires its own cue in current text', async () => {
    for (const word of cues) {
      const r = await reply(word + ' 2 mét', [table('2 mét', op)])
      assert.equal(r.base.limits.table_len, value)
    }
    const r = await reply('Đặt bàn 2 mét', [table('2 mét', op)], { history: [cues[0]] })
    assert.equal(r.intent, 'clarify')
    assert.match(r.message, /2 mét/)
    assert.doesNotMatch(r.message, /[37]/)
  })
}

for (const [text, history, allowed] of [
  ['đặt như vậy', ['6 bộ'], true], ['bàn 5 mét', ['6 bộ', '6 bộ'], false],
  ['đặt 7 bộ', ['6 bộ'], false], ['đặt 7', ['6 bộ'], false],
  ['đặt như vậy', ['6 bộ hay 8 bộ'], false], ['như vậy', ['6 bộ', '8 bộ'], false],
  ['như vậy', ['6 bộ', '8'], false],
]) {
  test('history ' + history + ' then ' + text, async () => {
    const r = await reply(text, [sets('6 bộ')], { history })
    assert.equal(r.intent, allowed ? 'set' : 'clarify')
    if (allowed) assert.equal(r.base.limits.max_sets, 6)
  })
}

test('a repeated history value can be used alongside a grounded current change', async () => {
  const r = await reply('bàn 5 mét', [sets('6 bộ'), table('5 mét')], { history: ['6 bộ', '6 bộ'] })
  assert.equal(r.base.limits.max_sets, 6)
})

test('source words use original case, spaces and at most 40 characters', async () => {
  const quote = '6 bộ ' + '🌿'.repeat(40)
  const r = await reply('Bàn  7 MÉT, ' + quote, [table('bàn 7 mét'), sets(quote)])
  assert.ok(r.message.includes('Bàn cắt 5 m → 7 m (“Bàn  7 MÉT”)'))
  assert.ok(r.message.includes('Số bộ 4 → 6 (“6 bộ ' + '🌿'.repeat(35) + '”)'))
})

test('the quote comes from the selected occurrence even after normalization', async () => {
  const r = await reply('So sánh 2,5 MÉT và 5 mét', [], {
    limits: { table_len: 3000 }, intent: 'compare', scenarios: [[table('2,5 mét')], [table('5 mét')]],
  })
  assert.match(r.message, /2,5 m \(“2,5 MÉT”\).*5 m \(“5 mét”\)/)
})

test('comparison message identifies only kept user changes', async () => {
  const r = await reply('6 bộ và 8 bộ', [], { intent: 'compare',
    scenarios: [[sets('6 bộ')], [sets('8 bộ')]] })
  assert.match(r.message, /Số bộ 4 → 6 \(“6 bộ”\).*Số bộ 4 → 8 \(“8 bộ”\)/)
  assert.doesNotMatch(r.message, /“”/)
})

test('prompt distinguishes transitions, comparisons and open choices', () => {
  const { instructions } = understanding(new Map())
  assert.match(instructions, /Đang 4 bộ.*6 bộ.*set/)
  assert.match(instructions, /So sánh 6 bộ và 8 bộ.*compare/)
  assert.doesNotMatch(instructions, /có hai giá trị → clarify/)
  assert.match(instructions, /Có xuất được sang AutoCAD không\?.*topics:? \[\]/)
  assert.match(instructions, /Nới cái gì thì đỡ tốn vải nhất\?.*find.*scenarios: \[\]/)
})

for (const intent of ['set', 'compare', 'find']) {
  test(intent + ' rejects any unaccounted operand for every substring and operation', async () => {
    for (const gap of [' hay ', ' hoặc là ', ', à nhầm, ', ' ?', ' xyz ', '!?', ' / ', '🧵', ' rồi ', '...']) {
      for (const [a, b, field] of [['6', '8 bộ', 'max_sets'], ['6 bộ', '8 bộ', 'max_sets'],
        ['5000', '6000', 'table_len'], ['sáu', '8 lớp', 'max_plies']]) {
        const text = a + gap + b
        for (let i = 0; i < text.length; i++) {
          for (let j = i + 1; j <= text.length; j++) {
            const quote = text.slice(i, j)
            for (const op of ['set', 'add', 'subtract', 'clear', 'mode']) {
              const change = op === 'mode' ? mode(quote) : sets(quote, op, field)
              const r = intent === 'compare' ? await reply(text, [], { intent, scenarios: [[change]] })
                : await reply(text, [change], { intent })
              assert.equal(r.intent, 'clarify', JSON.stringify({ text, quote, op }))
              assert.equal(r.base, null)
              assert.deepEqual(r.scenarios, [])
            }
          }
        }
      }
    }
  })
}

const mode = quote => ({ field: 'mode', op: 'set', mode: 'free', quote })
for (const [text, changes, expected] of [
  ['số bộ 6, 60 lớp, 8 bộ', [plies('60 lớp'), sets('8 bộ')], /6 bộ hay 8 bộ/],
  ['6 bộ, tối đa 6 hoặc là 8 lớp', [sets('6 bộ'), plies('8 lớp')], /số 6/],
  ['Đặt 6 bộ hay thêm 6 bộ?', [sets('Đặt 6 bộ')], /6 bộ/],
  ['Đang phân vân giữa 6 bộ và 8 bộ', [sets('8 bộ')], /6 bộ hay 8 bộ/],
  ['4 bộ đổi thành 8 bộ', [sets('8 bộ')], /4 bộ hay 8 bộ/],
  ['Đang 5 bộ đổi thành 8 bộ', [sets('8 bộ')], /5 bộ hay 8 bộ/],
  ['6 xyz 8 bộ', [sets('8 bộ')], /^Mình chưa rõ số 6 dùng cho giới hạn nào\. Bạn nói lại giúp mình nhé\.$/],
  ['5000 hay 6000', [table('5000')], /số 6000/],
  ['6 bộ hoặc không bộ', [sets('6 bộ')], /6 bộ hay 0 bộ/],
  ['không xyz 8 bộ', [sets('8 bộ')], /số không/],
  ['số bộ hai trăm', [sets('hai')], /200/],
  ['6 bộ một', [sets('6 bộ')], /một|1/],
  ['6 bộ, 6 lớp', [sets('6 bộ')], /6 lớp/],
  ['6 bộ, 6', [sets('6 bộ')], /số 6/],
  ['5000 xyz 5000', [table('5000')], /5000|5\.000/],
  ['6 bộ, tự do', [mode('6 bộ, tự do')], /6 bộ/],
  ['bỏ 6 bộ', [sets('bỏ 6 bộ', 'clear')], /6 bộ/],
  ['bỏ 4 lớp', [sets('bỏ 4 lớp', 'clear')], /4 lớp/],
  ['ban cat 6 met, 6 bo hay 8 bo', [table('6 met'), sets('8 bo')], /6 bộ hay 8 bộ/],
]) {
  test('open number in ' + text, async () => {
    const r = await reply(text, changes, { limits: { max_sets: text.startsWith('Đang phân') ? 6 : 4 } })
    assert.equal(r.intent, 'clarify')
    assert.match(r.message, expected)
  })
}

test('a retained sum cannot stand in for a missing set operand', async () => {
  const r = await reply('thêm 2 bộ, đặt 6 bộ', [], { intent: 'compare', scenarios: [[sets('2 bộ', 'add')]] })
  assert.equal(r.intent, 'clarify')
  assert.match(r.message, /6 bộ/)
})

test('a conjunction is not a fabric name', async () => {
  const r = await reply('Nới gì nhưng vẫn ít vải?', [], { intent: 'find' })
  assert.equal(r.scenarios[0].settings.mode, 'set')
})

test('unknown and omitted operands cannot be covered by automatic find suggestions', async () => {
  for (const text of ['6 bộ', '6 mét', '6']) {
    assert.equal((await reply(text, [], { intent: 'find' })).intent, 'clarify')
  }
})

test('user alternatives get a numbered question even on model clarification', async () => {
  const r = await reply('6 bộ hay 8 bộ', [], { intent: 'clarify' })
  assert.equal(r.message, 'Bạn muốn đặt số bộ là 6 bộ hay 8 bộ?')
})

test('clear accepts only its current limit and repeats of a known operand are safe', async () => {
  assert.equal((await reply('bỏ 4 bộ', [sets('bỏ 4 bộ', 'clear')])).base.limits.max_sets, null)
  assert.equal((await reply('6 bộ xyz sáu bộ', [sets('6 bộ')])).base.limits.max_sets, 6)
})

test('unaccented fields and units, explicit names before neighbouring units', async () => {
  for (const [text, a, b] of [['ban cat 6 met, toi da 80 lop', '6 met', '80 lop'],
    ['ban 6000, so lop 80', '6000', '80']]) {
    const r = await reply(text, [table(a), plies(b)])
    assert.deepEqual(r.base.limits, { table_len: 6000, max_sets: 4, max_plies: 80 })
  }
  const r = await reply('so bo 6, 60 lop', [sets('6'), plies('60 lop')])
  assert.deepEqual(r.base.limits, { ...current.limits, max_sets: 6 })
})

for (const transition of ['thành', 'lên', 'xuống', 'sang', 'qua', 'còn', '→', '->']) {
  test('marked transition ' + transition, async () => {
    assert.equal((await reply('Đang 4 bộ ' + transition + ' 6 bộ', [sets('6 bộ')])).base.limits.max_sets, 6)
  })
}

for (const [text, op, value] of [
  ['Tăng lên 8 bộ', 'set', 8], ['Tăng thêm 8 bộ', 'add', 12], ['8 bộ nữa', 'add', 12],
  ['8 bộ hơn', 'add', 12], ['8 bộ thêm', 'add', 12], ['2 bộ bớt', 'subtract', 2],
  ...['thành', 'xuống', 'còn', 'tới', 'đến'].map(target => ['Giảm ' + target + ' 8 bộ', 'set', 8]),
]) {
  test('operation from local words in ' + text, async () => {
    for (const proposed of ['add', 'subtract', 'set']) {
      const r = await reply(text, [sets(text, proposed)])
      if (proposed === op) assert.equal(r.base.limits.max_sets, value)
      else {
        assert.equal(r.intent, 'clarify')
        assert.deepEqual(r.message.match(/\d+/g), text.match(/\d+/g))
      }
    }
  })
}

test('Đặt 6 bộ thêm 2 lớp changes only the plies by addition', async () => {
  const r = await reply('Đặt 6 bộ thêm 2 lớp', [sets('6 bộ'), sets('2 lớp', 'add', 'max_plies')])
  assert.deepEqual(r.base?.limits, { ...current.limits, max_sets: 6, max_plies: 62 })
})

for (const cue of ['thêm', 'bớt', 'hơn', 'nữa']) {
  test('one cue affects at most one of two operands: ' + cue, async () => {
    const ops = understanding(new Map()).schema.properties.base.items.properties.op.enum
    const prefix = cue === 'bớt' ? 'subtract' : cue === 'thêm' ? 'add' : 'set'
    const suffix = cue === 'bớt' ? 'subtract' : 'add'
    for (const [a, b] of [['3 bộ', '2 lớp'], ['ba bộ', 'hai lớp']]) {
      for (const [text, left, right] of [
        [cue + ' ' + a + ' ' + b, prefix, 'set'],
        [a + ' ' + cue + ' ' + b, 'set', prefix],
        [a + ' ' + b + ' ' + cue, 'set', suffix],
        [a + ' ' + cue + ', đặt ' + b, suffix, 'set'],
      ]) {
        for (const x of ops) for (const y of ops) {
          const result = reply(text, [sets(a, x), sets(b, y, 'max_plies')])
          const label = [text, x, y].join(' / ')
          if (x === 'relax' || y === 'relax') {
            await assert.rejects(result, /Invalid change/, label)
          } else if (x !== left || y !== right) {
            assert.equal((await result).intent, 'clarify', label)
          } else {
            assert.deepEqual((await result).base?.limits, { ...current.limits,
              max_sets: { set: 3, add: 7, subtract: 1 }[x],
              max_plies: { set: 2, add: 62, subtract: 58 }[y],
            }, label)
          }
        }
      }
    }
  })
}

test('an earlier cue cannot change the next operation', async () => {
  const text = 'Tăng thêm 2 lớp, đặt 6 bộ'
  const add = sets('2 lớp', 'add', 'max_plies')
  assert.equal((await reply(text, [add, sets('6 bộ', 'add')])).intent, 'clarify')
  assert.deepEqual((await reply(text, [add, sets('6 bộ')])).base.limits, { ...current.limits, max_plies: 62, max_sets: 6 })
})

test('a hypothetical operand changes only the scenario, once', async () => {
  const text = 'Nếu bàn dài thêm 2 mét thì sao?'
  const more = table('2 mét', 'add')
  const r = await reply(text, [table('thêm 2 mét', 'add')], { intent: 'compare', scenarios: [[more]] })
  assert.deepEqual(r.base, current)
  assert.equal(r.scenarios[0].settings.limits.table_len, 7000)
  const duplicate = await reply(text, [], { intent: 'compare', scenarios: [[more, more]] })
  assert.equal(duplicate.intent, 'clarify')
})

test('separate scenarios can share an operand', async () => {
  const more = table('2 mét', 'add')
  const r = await reply('thêm 2 mét, 8 bộ', [], { intent: 'compare', scenarios: [[more], [more, sets('8 bộ')]] })
  assert.deepEqual(r.scenarios.map(s => s.settings.limits.table_len), [7000, 7000])
})

test('clear also expands a partial quote of the current value', async () => {
  const r = await reply('Bỏ giới hạn bàn 7,5 mét', [table('5 mét', 'clear')], { limits: { table_len: 7500 } })
  assert.equal(r.base.limits.table_len, 8000)
  assert.match(r.message, /“7,5 mét”/)
  const top = await reply('Bỏ giới hạn bàn 8 mét', [table('8 mét', 'clear')], { limits: { table_len: 8000 } })
  assert.equal(top.message, 'Bàn cắt đã ở mức tối đa 8 m, mình không bỏ giới hạn này được.')
})

test('a partial or long quote preserves the complete operand', async () => {
  for (const quote of ['5 mét', '2', 'Bàn 2', 'Bàn ' + 'rất '.repeat(12) + '2,5 mét']) {
    const r = await reply(quote.length > 40 ? quote : 'Bàn 2,5 mét', [table(quote)])
    assert.match(r.message, /“[^”]*2,5 mét”/)
  }
})

for (const fabric of ['tuyết', 'vai tuyet', 'nhung', 'vải có chiều', 'vai mot chieu', 'hoa văn một chiều',
  'hoa van 1 chieu', 'mỗi bộ một chiều', 'vải trơn', 'xoay tự do', 'vải có hướng',
  'hoa văn có hướng', 'chỉ cắt cùng chiều', 'không được xoay', 'xoay 180°']) {
  test('find respects text even without a model mode for ' + fabric, async () => {
    const r = await reply(fabric + ', nới gì?', [], { intent: 'find', scenarios: [[table('invented')]] })
    assert.deepEqual(r.scenarios.map(s => [s.settings.mode, s.settings.limits.table_len, s.settings.limits.max_sets]),
      [['one', 6000, 6], ['one', 5000, 6], ['one', 6000, 4]])
  })
}
