import { readFile, writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: { url: { type: 'string' }, plan: { type: 'string' }, cases: { type: 'string' }, out: { type: 'string' } },
})
if (!values.url || !values.plan || !values.cases || !values.out) {
  console.error('Usage: node ai/eval/run.mjs --url <server> --plan <plan_id> --cases <file> --out <file>')
  process.exit(1)
}

function matches(settings, partial) {
  return !!settings && (!Object.hasOwn(partial, 'mode') || settings.mode === partial.mode) &&
    Object.entries(partial.limits ?? {}).every(([k, v]) => settings.limits?.[k] === v)
}

// A broad expectation and a specific one may match the same scenario. Assign each once.
function covers(actual, expected) {
  if (!expected.length) return true
  return actual.some((s, i) => matches(s, expected[0]) &&
    covers(actual.filter((_, j) => i !== j), expected.slice(1)))
}

function differences(expect, reply) {
  const diffs = []
  const diff = (key, wanted, got) => diffs.push(`${key} expected ${JSON.stringify(wanted)}, got ${JSON.stringify(got)}`)
  if (![expect.intent].flat().includes(reply.intent)) diff('intent', expect.intent, reply.intent)
  if (Object.hasOwn(expect, 'tab') && expect.tab !== reply.tab) diff('tab', expect.tab, reply.tab)
  if (expect.topics) {
    const topics = reply.topics ?? []
    if (expect.topics.length ? !expect.topics.includes(topics[0]?.id) : topics.length > 0) {
      diff('topics', expect.topics, topics.map(t => t.id))
    }
  }
  if (Object.hasOwn(expect, 'reason') && ![expect.reason].flat().includes(reply.reason)) {
    diff('reason', expect.reason, reply.reason)
  }
  if (expect.base) {
    const base = { ...reply.current, ...expect.base, limits: { ...reply.current?.limits, ...expect.base.limits } }
    if (!matches(reply.base, base)) diff('base', base, reply.base)
  }
  if (expect.scenarios) {
    const actual = reply.scenarios?.map(s => s.settings) ?? []
    if ((reply.intent !== 'find' && actual.length !== expect.scenarios.length) ||
        !covers(actual, expect.scenarios)) diff('scenarios', expect.scenarios, actual)
  }
  return diffs
}

async function evaluate({ id, group, text, draft = null, previous = [], expect }) {
  const start = performance.now()
  let reply, diffs
  try {
    const response = await fetch(new URL('/api/ai/ask', values.url), {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ plan_id: values.plan, order_id: null, text, draft, previous }),
    })
    reply = await response.json()
    diffs = response.ok ? differences(expect, reply) : [`HTTP ${response.status} ${reply.code}`]
  } catch {
    diffs = ['No usable response']
  }
  const pass = !diffs.length
  console.log(pass ? 'PASS' : 'FAIL', id, ...diffs)
  return { id, group, pass, diffs, reply, ms: reply?.ms ?? Math.round(performance.now() - start),
    cost_usd: Number.isFinite(reply?.cost_usd) ? reply.cost_usd : null }
}

const cases = JSON.parse(await readFile(values.cases, 'utf8'))
const results = []
let next = 0
async function worker() {
  while (next < cases.length) {
    const index = next++
    results[index] = await evaluate(cases[index])
  }
}
await Promise.all(Array.from({ length: 4 }, worker))
const count = items => items.filter(r => r.pass).length
const groups = Object.groupBy(results, r => r.group)
for (const [group, items] of Object.entries(groups)) console.log(group, `${count(items)}/${items.length}`)
const times = results.map(r => r.ms).sort((a, b) => a - b)
const n = times.length
const median = n ? (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2 : 0
const known = results.filter(r => r.cost_usd !== null)
const total = known.reduce((sum, r) => sum + r.cost_usd, 0)
const summary = { passed: count(results), cases: n, median_ms: median, max_ms: times.at(-1) ?? 0,
  mean_usd: known.length ? total / known.length : null, total_usd: total, unknown_costs: n - known.length }
const mean = known.length ? '$' + summary.mean_usd.toFixed(7) : 'unknown'
console.log(`${summary.passed}/${n} median ${median} ms max ${summary.max_ms} ms mean ${mean} total $${total.toFixed(7)} unknown costs ${summary.unknown_costs}`)
await writeFile(values.out, JSON.stringify({ summary, results }, null, 2) + '\n')
if (summary.passed !== n) process.exitCode = 1
