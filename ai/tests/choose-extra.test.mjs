import test from 'node:test'
import assert from 'node:assert/strict'
import { choose } from '../choose.mjs'
import { readPrice, scan } from '../numbers.mjs'
import { goalQuestion, readGoal } from '../goal.mjs'

const item = (id, total_m, verdict) => ({
  id, label: id, total_m, markers: 5, spreads: 8, verdict,
  settings: { mode: 'one', limits: { table_len: 5000, max_sets: 4, max_plies: 60 } },
})

test('a run with one item has no winner', async () => {
  const one = await choose({ priority: null, scope: 'run', price: 85000 },
    { state: 'done', best: 'base', items: [item('base', 767.81, null)] })
  assert.equal(one.best, null)
  const two = await choose({ priority: null, scope: 'run', price: 85000 },
    { state: 'done', best: 'S1', items: [item('base', 767.81, null), item('S1', 739.34, 'less')] })
  assert.equal(two.best, 'S1')
})

test('two different prices ask which one, one bad price asks for the unit', () => {
  for (const text of ['Vải 80 nghìn hay 90 nghìn một mét?', 'vải 80k/m hoặc 90k/m']) {
    assert.equal(readPrice(scan(text)).question, 'Mình thấy hơn một giá vải. Bạn chọn một giá giúp mình nhé.', text)
  }
  assert.match(readPrice(scan('Vải 85 một mét thì tốn bao nhiêu tiền?')).question, /kèm đơn vị/)
})

for (const text of ['Tìm cách tiết kiệm 2 mét vải mỗi áo', 'Giảm 3% trên mỗi bộ', 'Giảm 5% chiều dài bàn cắt',
  'Giảm 1 mét chiều dài của bàn cắt', 'Tiết kiệm tối đa 5 mét vải', 'Giảm không quá 3% vải']) {
  test('not a goal for the whole order: ' + text, () => {
    const now = scan(text)
    if (now.goals.length) assert.equal(readGoal(now, { total_m: 767.81 }).question, goalQuestion)
  })
}

test('kip and riel are not đồng', () => {
  for (const text of ['Một mét vải giá 85 nghìn kip thì hết bao nhiêu?', 'Vải 85 nghìn riel một mét']) {
    assert.ok(readPrice(scan(text)).question, text)
  }
})
