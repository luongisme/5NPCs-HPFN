import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

for (const fail of [true, false]) {
  test('eval ' + (fail ? 'reports differences and exits 1' : 'accepts matching cases'), async t => {
    const tmp = mkdtempDisposableSync(join(import.meta.dirname, 'eval-'))
    t.after(() => tmp.remove())
    const cases = join(tmp.path, 'input.json')
    const out = join(tmp.path, 'output.json')
    const plan = '0123456789abcdef'
    const current = { mode: 'one', limits: { table_len: 5000, max_sets: 4, max_plies: 60 } }
    const longer = { ...current, limits: { ...current.limits, table_len: 7000 } }
    const expected = { limits: { table_len: 7000 } }
    const inputs = [
      { intent: ['set', 'compare'], base: fail ? { mode: 'set' } : {}, scenarios: [expected, { mode: 'one' }] },
      { intent: 'find', scenarios: [expected] },
      { intent: 'compare', scenarios: fail ? [expected] : [{ mode: 'one' }, expected] },
      { intent: 'refuse', reason: fail ? 'price' : 'pieces' },
      { intent: 'navigate', tab: fail ? 'order' : 'marker' },
      { intent: 'compare', base: { limits: { max_sets: 4 } }, scenarios: [expected, fail ? expected : {}] },
      { intent: 'refuse', reason: ['price', fail ? 'quantity' : 'pieces'] },
      { intent: 'explain', topics: fail ? ['bot'] : ['privacy', 'offline'] },
      { intent: 'explain', topics: fail ? ['bot'] : [] },
      { intent: 'explain', topics: fail ? [] : ['offline'] },
    ].map((expect, i) => ({
      id: 'case' + i, group: i < 3 ? 'first' : 'last', text: String(i), expect,
      draft: current, previous: [{ user: 'xin chào', bot: 'chào' }],
    }))
    writeFileSync(cases, JSON.stringify(inputs))
    let active = 0, peak = 0
    const server = createServer(async (req, res) => {
      assert.equal(req.url, '/api/ai/ask')
      let raw = ''
      for await (const chunk of req) raw += chunk
      const { text, previous, draft, plan_id } = JSON.parse(raw)
      assert.equal(plan_id, plan)
      assert.deepEqual(draft, current)
      assert.deepEqual(previous, inputs[text].previous)
      peak = Math.max(++active, peak)
      await delay(40)
      active--
      res.end(JSON.stringify({
        intent: ['compare', 'find', 'compare', 'refuse', 'navigate', 'compare', 'refuse'][text] ?? 'explain',
        topics: text === '8' ? [] : [{ id: 'offline' }, { id: 'bot' }],
        reason: 'pieces', tab: 'marker', current, base: current,
        scenarios: [{ settings: longer }, { settings: current }],
        cost_usd: fail ? undefined : text === '0' ? undefined : text === '1' ? 0 : 0.125, ms: 10 + Number(text),
      }))
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => server.close())
    const child = spawn(process.execPath, ['ai/eval/run.mjs', '--url', 'http://127.0.0.1:' + server.address().port,
      '--plan', plan, '--cases', cases, '--out', out], { windowsHide: true })
    let log = ''
    child.stdout.on('data', b => { log += b })
    child.stderr.on('data', b => { log += b })
    const [exit] = await once(child, 'close')
    assert.equal(exit, Number(fail), log)
    assert.equal(peak, 4)
    assert.match(log, /first/)
    assert.match(log, /last/)
    assert.match(log, /median 14\.5 ms/)
    const report = JSON.parse(readFileSync(out, 'utf8'))
    assert.equal(report.results[0].cost_usd, null)
    assert.equal(report.summary.unknown_costs, fail ? 10 : 1)
    assert.equal(report.summary.mean_usd, fail ? null : 1 / 9)
    assert.equal(report.summary.total_usd, fail ? 0 : 1)
    assert.match(log, fail ? /unknown costs 10/ : /unknown costs 1\b/)
    assert.deepEqual(report.results.map(r => r.pass), inputs.map((_, i) => !fail || i === 1))
    if (fail) assert.match(report.results[6].diffs[0], /reason expected/)
    if (fail) for (const row of report.results.slice(7)) assert.match(row.diffs[0], /topics expected/)
  })
}
