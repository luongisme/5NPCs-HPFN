import test from 'node:test'
import assert from 'node:assert/strict'
import { readNumber, scan } from '../numbers.mjs'

test('only specified counted nouns, degree units and indefinite phrases are excluded', () => {
  for (const suffix of ['sơ đồ', 'bàn trải', 'chiều', 'lần', 'lượt', 'phương án', 'phút', 'giây', 'cách', '°', 'độ']) {
    assert.equal(scan('2 ' + suffix).mentions.length, 0, suffix)
  }
  for (const suffix of ['chút', 'ít', 'tí', 'số', 'cái']) {
    assert.equal(scan('một ' + suffix).mentions.length, 0)
    assert.equal(scan('1 ' + suffix).mentions.length, 1)
  }
  assert.deepEqual(scan('180°, 6 bộ một, hai bàn, tư lăm mốt').mentions.map(m => m.value), [6, 1, 2])
  assert.deepEqual(scan('không xyz 6 bộ').mentions.map(m => m.value), [0, 6])
})

for (const [text, value, field = 'table_len', quote = text] of [
  ['số bộ 5', 5, 'max_sets'], ['5,5 m', 5500], ['5.5 mét', 5500],
  ['số bộ 5,5', 5.5, 'max_sets'], ['số bộ 5.5', 5.5, 'max_sets'],
  ['không quá 5 mét', 5000], ['1.200 ly', 1200], ['1.200 li', 1200],
  ['1.200 mm', 1200], ['1.200', 1200], ['1.200 m', 1200],
  ['5m2', 5200], ['5m25', 5250], ['5m25', 5250, 'table_len', '5m'],
  ['một thước', 1000], ['hai mét rưỡi', 2500], ['5 phân rưỡi', 55],
  ['mười hai met', 12000], ['mười lớp', 10, 'max_plies'],
  ['chín mươi chín bộ', 99, 'max_sets'], ['hai mươi lăm bộ', 25, 'max_sets'],
  ['ba mươi mốt bộ', 31, 'max_sets'], ['tám ly', 8], ['bảy li', 7],
  ['hai trăm lớp', 200, 'max_plies', 'hai'], ['một trăm lẻ ba lớp', 103, 'max_plies'],
  ['một trăm tám mươi độ, năm nghìn mm', 5000], ['sáu ngàn hai trăm mm', 6200],
  ['bốn cm', 40], ['sáu mét', 6000], ['năm mét', 5000],
  ['1000', 1000], ['100000', 100000],
  ['25 mét', 25000, 'table_len', '5 mét'], ['25,5 mét', 25500, 'table_len', '5'],
  ['-1 mét', -1000, 'table_len', '1 mét'], ['mười hai mét', 12000, 'table_len', 'hai mét'],
  ['BÀN  5   MÉT'.normalize('NFD'), 5000, 'table_len', '5 mét'],
  ['4 bộ, bàn 5 mét', 5000, 'table_len', 'bàn 5'],
  ['một bộ', 1, 'max_sets'], ['bớt một bộ mỗi sơ đồ', 1, 'max_sets'],
  ['6 bộ một sơ đồ', 6, 'max_sets'], ['một chiều, 4 bộ', 4, 'max_sets'],
  ['hai bộ một lần', 2, 'max_sets'], ['8 lớp một lượt', 8, 'max_plies'],
  ['một sơ đồ một bộ', 1, 'max_sets'],
]) {
  test(`read ${text} from “${quote}”`, () => {
    assert.equal(readNumber([text], quote, field).value, value)
  })
}

for (const text of ['6 bộ hoặc một bộ', '6 bộ một sơ đồ hay 8 bộ', '6 bộ và một bộ']) {
  test('keep real alternatives in ' + text, () => assert.ok(readNumber([text], text, 'max_sets').question))
}

for (const text of ['5', 'bàn dài', '4 mét và 5 mét', '6-8m', '999', '100001']) {
  test(`clarify ${text}`, () => assert.ok(readNumber([text], text, 'table_len').question))
}

for (const [text, quote, value] of [
  ['So sánh bàn 25 mét với bàn 5 mét', '25 mét', 25000],
  ['So sánh bàn 25 mét với bàn 5 mét', '5 mét', 5000],
  ['5 mét và 25 mét', '5 mét', 5000],
  ['5 mét rưỡi và 5 mét', '5 mét', 5000],
  ['-5 mét và 5 mét', '5 mét', 5000],
  ['5 mét đến 8 mét, bàn 5 mét', '5 mét', 5000],
  ['25 mét và 25 mét', '5 mét', 25000],
]) {
  test('prefer whole expressions in ' + text + ' for ' + quote, () => {
    assert.equal(readNumber([text], quote, 'table_len').value, value)
  })
}

for (const text of ['25 mét và 35 mét', '5 mét rưỡi hoặc 25 mét', '5 mét và -15 mét']) {
  test('clarify different partial readings in ' + text, () => {
    assert.ok(readNumber([text], text.startsWith('5 mét và') ? '5' : '5 mét', 'table_len').question)
  })
}

test('a quote in the current message takes precedence over older messages', () => {
  assert.equal(readNumber(['25 mét', '5 mét'], '5 mét', 'table_len').value, 25000)
})

for (const [unit, field] of [['bộ', 'max_sets'], ['lớp', 'max_plies']]) {
  test('no thousands for ' + unit, () => {
    assert.equal(readNumber(['0.005 ' + unit], '005', field).value, 0.005)
  })
}
