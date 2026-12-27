import test from 'node:test'
import assert from 'node:assert/strict'
import { readOrderChange } from '../order.mjs'

const rows = counts => Object.entries(counts).map(([size, quantity]) => ({ size, quantity }))
const counts = { S: 245, M: 245, L: 190, XL: 130 }
const source = { width: 1500, order: rows(counts) }
const read = text => readOrderChange(text, structuredClone(source))

for (const [text, width] of [
  ['đổi khổ 145', 1450], ['Đổi khổ vải thành 1600', 1600], ['nếu khổ 1m45 thì sao', 1450],
  ['kho 1m6', 1600], ['khổ 1.450', 1450], ['khổ 1,45', 1450], ['khổ 0.5', 500],
  ['khổ 4', 4000], ['khổ 50', 500], ['khổ 400', 4000], ['khổ 500', 500], ['khổ 4000', 4000],
  ['khổ 1450 mm', 1450], ['khổ 1450ly', 1450], ['khổ 1450 li', 1450],
  ['khổ 145 phân', 1450], ['khổ 145cm', 1450], ['khổ 1.45 m', 1450], ['khổ 1,45 mét', 1450],
  ...['thành', 'còn', 'xuống', 'lên', 'sang', '→'].map(word => ['đổi khổ từ 150 ' + word + ' 145', 1450]),
  ['giảm khổ còn 1m45', 1450],
  ['khổ 1.450 m', 1450], ['khổ vải rộng 145 cm', 1450],
  ['thay khổ vải 145', 1450], ['khổ vải mới là 1,45 mét', 1450],
]) test(text, () => assert.deepEqual(read(text).change, { width, order: null }))

for (const [text, result, replace = false] of [
  ['đổi thành 2 XL 1 XS', { XL: 2, XS: 1 }, true],
  ['đổi đơn thành 2 XL, 1 XS', { XL: 2, XS: 1 }, true], ['sang 2 XL', { XL: 2 }, true],
  ['chỉ cắt hai XL', { XL: 2 }, true], ['chỉ làm XS: 50', { XS: 50 }, true], ['chỉ còn 20 L', { L: 20 }, true],
  ['khách đặt thêm ba mươi áo size L', { L: 220 }], ['thêm 20 áo M nữa', { M: 265 }], ['số lượng XL 200', { XL: 200 }], ['Giảm cỡ M 10 áo, đặt cỡ L 30 áo', { M: 235, L: 30 }],
  ['đơn mới chỉ còn 100 M và 50 L', { M: 100, L: 50 }, true],
  ['XL thành 200', { XL: 200 }], ['đổi XL thành 200', { XL: 200 }], ['xl: 200', { XL: 200 }],
  ['tăng XL thêm 20', { XL: 150 }], ['giảm XL 30', { XL: 100 }], ['giảm XL còn 30', { XL: 30 }],
  ['Giảm cỡ XL còn 100 cái', { XL: 100 }], ['Thêm 20 áo cỡ M vào đơn', { M: 265 }],
  ['thêm hai mươi áo cỡ m', { M: 265 }], ['XL một nghìn hai trăm', { XL: 1200 }],
  ['1.200 xXl', { XXL: 1200 }], ['2xl: 23, 3XL: 24', { '2XL': 23, '3XL': 24 }],
  ['100 cỡ m', { M: 100 }], ['100 M, 50 L', { M: 100, L: 50 }], ['100 áo cỡ M', { M: 100 }],
  ['cộng 5 XXS, 2 XXXL', { XXS: 5, XXXL: 2 }], ['bớt 10 S, 20 L, thêm 2 XS', { S: 235, L: 170, XS: 2 }],
  ['trừ XL 10, M 20', { XL: 120, M: 225 }], ['tăng XL lên 140', { XL: 140 }],
  ['giảm hai mươi M và ba mươi S', { M: 225, S: 215 }],
  ['XL một nghìn không trăm hai mươi', { XL: 1020 }],
  ['XL còn một cái', { XL: 1 }], ['thêm một cái cỡ M', { M: 246 }],
  ['đổi số lượng cỡ XL thành 200', { XL: 200 }], ['giảm số lượng XL còn 30', { XL: 30 }],
  ['giảm M xuống 200', { M: 200 }], ['tăng L là 202', { L: 202 }], ['XS 1000000', { XS: 1000000 }],
]) test(text, () => {
  const preview = read(text)
  assert.deepEqual(preview.change, { width: null, order: rows(replace ? result : { ...counts, ...result }) })
  const total = Object.values(replace ? result : { ...counts, ...result }).reduce((sum, n) => sum + n, 0)
  const detail = replace ? 'Đơn mới chỉ gồm các cỡ này.' : 'Các cỡ khác giữ nguyên.'
  assert.equal(preview.message, 'Mình đổi số lượng đặt thành ' + total + ' sản phẩm. ' + detail)
})

for (const verb of ['bỏ', 'xóa', 'không làm']) test(verb + ' cỡ S', () => {
  assert.deepEqual(read(verb + ' cỡ S').change.order, source.order.slice(1))
})

test('merge, remove and preserve source order', () => {
  assert.deepEqual(read('thêm 60 XS, bỏ cỡ S').change.order, rows({ M: 245, L: 190, XL: 130, XS: 60 }))
  assert.deepEqual(read('khổ 1m45, XL 200').change, { width: 1450, order: rows({ ...counts, XL: 200 }) })
  assert.deepEqual(read('XL 200, khổ 145').change, { width: 1450, order: rows({ ...counts, XL: 200 }) })
})

test('current size names, numeric sizes need a label', () => {
  const before = { width: 1500, order: rows({ '38': 42, 'Tall-A': 6 }) }
  for (const label of ['cỡ', 'size']) {
    assert.deepEqual(readOrderChange('thêm 5 ' + label + ' 38, 2 tall-a', before).change.order,
      rows({ '38': 47, 'Tall-A': 8 }))
  }
  assert.ok(readOrderChange('38 42', before).question)
  assert.deepEqual(before.order, rows({ '38': 42, 'Tall-A': 6 }))
})

for (const text of ['khổ 499', 'khổ 4001', 'khổ 4.1', 'khổ 49', 'khổ 401', 'khổ 499mm',
  'khổ 450cm', 'khổ 145 inch', 'khổ 15 tấc', 'khổ 145 hoặc 150', 'đổi khổ', '100 m',
  'đổi XL thành XXL', 'XL 130', 'khổ 150', 'bỏ S, bỏ M, bỏ L, bỏ XL', 'XL 200, XL 300',
  '200 XL 300', 'XL 200, 300', 'đổi thành 2 XL 1', 'khổ 145, XL', 'XL 0', 'XL -1', 'XL 1,5',
  'giảm XL 131', 'giảm XL 130', 'XS 1000001', 'Đừng đổi khổ 145', 'không đổi khổ 145',
  'khổ 145, 20 ABC', 'khổ 145, XL 0', 'khổ 145, 100 m', 'XL 200 hoặc 300',
  'đổi khổ 145 hay 160 XS', 'tăng giảm XL 100', 'tăng XL bớt 20', 'XL 1.20', 'XL 2.0',
  'khổ 145, không 20 XS', 'XL 1.000.001', 'khổ 145, 2 XL hay 1 XS']) {
  test('ask without a partial change: ' + text, () => {
    assert.ok(read(text).question)
    assert.equal(read(text).change, undefined)
  })
}

for (const text of ['giảm khổ 50 phân', 'thêm 5 cm khổ']) test(text, () => {
  assert.equal(read(text).question, 'Bạn muốn khổ vải thành bao nhiêu?')
})

for (const text of ['đổi sơ đồ thành 2 XL 1 XS', 'đổi tỷ lệ 2 XL']) test(text, () => {
  assert.equal(read(text).question, 'Mình đổi được số lượng đặt của đơn, không đặt được tỷ lệ của một sơ đồ.')
})

for (const text of ['khổ 145, bàn 6 m', 'thêm 20 XL và 4 bộ', 'khổ 145, 20 lớp',
  'khổ 145, vải nhung', 'XL 200, mỗi bộ một chiều', 'khổ 145, xoay tự do',
  'khổ 145, giá 85k/m', 'XL 200, tiết kiệm 3% vải', 'khổ 145, xuống dưới 750 mét',
  'XL 100, giảm 5 mét vải', 'khổ 145, giảm 20 m vải', 'khổ 145, tổng vải còn 700 m',
  'khổ 145, 2 XL, giảm còn 750m', 'XL 200, giảm 3 m', 'khổ 145, giảm 3 m']) {
  test(text, () => assert.equal(read(text).question,
    'Mình làm từng việc nhé. Bạn muốn đổi đơn hàng trước hay đổi thiết lập trước?'))
}

for (const text of ['giảm XL một nửa', 'giảm một nửa XL', 'giam XL mot nua', 'đơn mới 100 M, 50 L', 'mỗi cỡ thêm 20',
  'Chỉ làm thêm 20 áo cỡ M', 'Đặt size 38,40: 100 áo'])
  test('asks: ' + text, () => assert.ok(read(text).question))

for (const phrase of ['khổ đổi còn 145', 'khổ còn 1m45', 'khổ xuống 145', 'giảm khổ còn 145', 'Khổ vải đổi còn 145 thì làm sao?']) {
  test('absolute width ' + phrase, () => assert.deepEqual(read(phrase).change, { width: 1450, order: null }))
}
test('relative width still asks', () => assert.equal(read('giảm khổ 5 phân').question, 'Bạn muốn khổ vải thành bao nhiêu?'))

test('width preview starts with the actual change', () => {
  assert.equal(read('Khổ vải đổi còn 145').message, 'Mình đổi khổ vải còn 1450 mm, số lượng các cỡ giữ nguyên.')
})

test('quantity preview leads with the resulting order size', () => {
  assert.equal(read('Thêm 20 áo cỡ M').message, 'Mình đổi số lượng đặt thành 830 sản phẩm. Các cỡ khác giữ nguyên.')
  assert.equal(read('Chỉ làm 20 L').message, 'Mình đổi số lượng đặt thành 20 sản phẩm. Đơn mới chỉ gồm các cỡ này.')
  assert.equal(read('Khổ 145, thêm 20 áo cỡ M').message, 'Mình đổi khổ vải còn 1450 mm và số lượng đặt thành 830 sản phẩm. Các cỡ khác giữ nguyên.')
})
