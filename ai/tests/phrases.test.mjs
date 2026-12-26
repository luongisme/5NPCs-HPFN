import test from 'node:test'
import assert from 'node:assert/strict'
import { readNumber, readPrice, scan } from '../numbers.mjs'
import { goalQuestion, readGoal } from '../goal.mjs'

const unsupported = 'Mình chỉ tính được giá theo đồng cho một mét vải.'
const price = text => readPrice(scan(text))
const goal = text => readGoal(scan(text), { total_m: 767.81 })

for (const unit of ['mét vuông', 'm2', 'm²', 'cây', 'cuộn', 'ký', 'tấm', 'khúc', 'kiện', 'yard', 'áo', 'gụ']) {
  test('reject the whole denominator ' + unit, () => {
    for (const text of [
      'Giá vải theo ' + unit + ' là 85k, tính ra tiền',
      'Tính theo ' + unit + ', giá vải 85k/m',
      'Giá vải 85k cho mỗi ' + unit, '85k cho một ' + unit,
      'Vải 85k theo ' + unit, 'Một ' + unit + ' vải, giá 85k',
      '1 ' + unit + ' giá 85k', 'giá 85k/' + unit,
    ]) assert.equal(price(text).question, unsupported, text)
  })
}

for (const unit of ['/m', '/mét', 'một mét', 'mỗi mét', '1 mét', 'mỗi một mét', 'theo mét', 'cho một mét']) {
  test('metre on either side of the amount ' + unit, () => {
    for (const text of [unit + ' dài giá vải là 85k', '85k ' + unit + ' vải', '85k giá vải ' + unit]) {
      assert.deepEqual(price(text), { price: 85000 }, text)
    }
  })
}

for (const text of ['85.000₫/m', '85000 ₫', 'Giá vải là khoảng 85k', 'Vải có giá tầm 85k', 'Tiền vải cỡ 85k',
  'Một chút, giá vải 85k', 'Một phương án, giá 85k/m', 'Mỗi sơ đồ, giá 85k/m', 'Mỗi bộ, giá 85k/m',
  'A/B/C, giá 85k/m', '85k một chút', '85k mỗi sơ đồ']) {
  test('whole price ' + text, () => assert.deepEqual(price(text), { price: 85000 }))
}

for (const text of ['Vải giá lạ 85k', 'Mỗi mét lạ 85k', 'Vải 85k lạ mỗi mét', '85k/mệt']) {
  test('reject accented lookalike ' + text, () => assert.ok(price(text).question))
}

test('the one in a second price is part of the amount', () => {
  for (const text of ['1 triệu/m hay 90k/m', '90k/m hay 1 triệu/m']) {
    assert.match(price(text).question, /hơn một giá/, text)
  }
})

test('a later denominator rules out the unitless fallback', () => {
  assert.ok(price('Vải 85k, tính theo cây').question)
})

for (const text of ['85k cho mỗi một mét', '85k tính theo mét', '85k có mỗi mét', 'mỗi mét khoảng 85k']) {
  test('extra words between amount and metre: ' + text, () => assert.ok(price(text).question))
}

test('a compact command still owns its operand beside a price', () => {
  const fabric = scan('Giảm 1m50 vải giá 85k')
  assert.equal(fabric.goals[0]?.value, 1.5)
  assert.equal(fabric.prices[0]?.value, 85000)
  const table = scan('Bàn 1m50 giá 85k')
  assert.equal(table.mentions[0]?.value, 1500)
  assert.equal(table.prices[0]?.value, 85000)
})

for (const text of ['Vải 85k 1mm', 'Vải 85k 1m2', '1m2 vải giá 85k']) {
  test('an unsupported price unit cannot supply a table length: ' + text, () => {
    assert.equal(price(text).question, unsupported)
    assert.ok(readNumber(['Đặt bàn như vậy', text], '1', 'table_len').question)
  })
}

// Insert a word in every gap, including the gaps inside multiword units and modifiers.
for (const [words, read] of [
  ['giá vải là khoảng 85k', price],
  ['mỗi một mét dài giá vải là 85k', price],
  ['85k giá vải cho một mét', price],
  ['giảm được thêm ít nhất khoảng 5%', goal],
  ['còn tổng lượng vải là chừng 700 mét', goal],
]) {
  const tokens = words.split(' ')
  for (let i = 1; i < tokens.length; i++) {
    const text = tokens.toSpliced(i, 0, 'zulu').join(' ')
    test('unknown word asks back: ' + text, () => {
      if (read === goal) assert.deepEqual(read(text), { question: goalQuestion })
      else assert.ok(read(text).question)
    })
  }
}

for (const [text, kind, value] of [
  ['Giảm lượng vải xuống còn độ 700 mét', 'total', 700],
  ['đỡ tốn 2,5 phần trăm vải', 'saving_percent', 2.5], ['đỡ hao 20 mét vải', 'saving_m', 20],
  ['Còn cỡ 700 mét', 'total', 700], ['đỡ là 2 mét', 'saving_m', 2],
  ['giam xuong con do 700 met', 'total', 700],
  ['dưới độ 700m', 'total', 700], ['đỡ 2m', 'saving_m', 2], ['do 2m', 'saving_m', 2],
  ['Giảm được thêm ít nhất khoảng 5%', 'saving_percent', 5],
  ['tiết kiệm tối thiểu tầm 1m50 vải', 'saving_m', 1.5],
  ['Bớt đi hơn 15m5', 'saving_m', 15.5], ['Còn tổng lượng vải là chừng 700 mét', 'total', 700],
  ['xuống đến mức cỡ 700m25', 'total', 700.25], ['giảm tới 3%', 'saving_percent', 3],
]) test('goal phrase ' + text, () => assert.deepEqual(goal(text), { goal: { kind, value } }))

for (const text of ['độ 700 mét', 'giảm 1m500 vải', 'giảm 1m50%', 'giảm 1m50 mét', 'Giảm 1m50 và 2%']) {
  test('ambiguous goal ' + text, () => assert.equal(goal(text).question, goalQuestion))
}

for (const [text, quote] of [
  ['Tiết kiệm 1m50 vải', '1m50'], ['Bớt 15m5', '15m5'], ['Dùng 6 mét vải', '6 mét'],
  ['Vải cần 7m', '7m'], ['Có 5m25 vải với bàn hiện tại', '5m25'], ['Bạn dùng vải dài 4 m', '4 m'],
]) test('fabric history cannot supply table length: ' + text, () => {
  assert.ok(readNumber(['Đặt bàn như số đó', text], quote, 'table_len').question)
  assert.equal(readNumber(['Đặt bàn như số đó', text, 'Bàn dài 8 mét'], '8 mét', 'table_len').value, 8000)
})
