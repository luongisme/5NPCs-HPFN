import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { vi } from './numbers.mjs'
import { centimetres, goalConclusion, goalLimit, validGoal } from './goal.mjs'
import { capped, differences, modeWarning, validSettings } from './understand.mjs'

const UNCLEAR_DENOMINATOR = 200n // 1/200 = 0.5%
export const validId = id => typeof id === 'string' && /^[a-f0-9]{16}$/i.test(id)

function validRun({ request_id, plan_id, order_id, order_name, base, minutes = 1, scenarios, goal }) {
  if (order_name !== undefined && (typeof order_name !== 'string' || !order_name.trim() ||
      [...order_name.trim()].length > 120)) return false
  if (typeof request_id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(request_id) ||
      !(plan_id || order_id) || !Number.isInteger(minutes) || minutes < 1 || minutes > 5 ||
      !validSettings(base) || !Array.isArray(scenarios)) return false
  if (goal === undefined ? scenarios.length > 3 :
    !validGoal(goal) || !scenarios.length || scenarios.length > 4) return false
  const ids = new Set(['base'])
  for (const s of scenarios) {
    if (typeof s?.id !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(s.id) ||
        ids.has(s.id) || !validSettings(s.settings)) return false
    ids.add(s.id)
  }
  return true
}

function item(id, settings, label) {
  return {
    id, settings, label, plan_id: null, state: 'queued', elapsed_s: 0, queue_place: 0, error: null,
    total_m: null, efficiency: null, markers: null, spreads: null, delta_m: null, verdict: null,
  }
}

function update(item, progress) {
  const { state, queue_place, elapsed_s, step, options, best } = progress
  if (!['running', 'queued', 'done', 'stopped', 'failed'].includes(state) ||
      !Number.isSafeInteger(queue_place) || queue_place < 0 || !Number.isFinite(elapsed_s) || elapsed_s < 0 ||
      typeof step !== 'string' || !Array.isArray(options) || (best !== null && typeof best !== 'string')) {
    throw new Error('Invalid progress')
  }
  const keys = new Set()
  for (const option of options) {
    if (typeof option?.key !== 'string' || !option.key || keys.has(option.key) || typeof option.valid !== 'boolean' ||
        (option.valid && (!Number.isFinite(option.total_m) || option.total_m < 0 ||
          !Number.isFinite(option.efficiency) || option.efficiency < 0 || option.efficiency > 100 ||
          !Number.isSafeInteger(option.markers) || option.markers < 0 ||
          !Number.isSafeInteger(option.spreads) || option.spreads < 0))) throw new Error('Invalid option')
    keys.add(option.key)
  }
  if (best !== null && !keys.has(best)) throw new Error('Missing best option')
  const option = state === 'failed' ? null : options.find(o => o.key === best && o.valid)
  // Commit a complete snapshot only after every check, even on a terminal read.
  Object.assign(item, {
    state, queue_place, elapsed_s, error: state === 'failed' ? step || 'Kế hoạch thất bại.' : null,
    total_m: option?.total_m ?? null, efficiency: option?.efficiency ?? null,
    markers: option?.markers ?? null, spreads: option?.spreads ?? null,
  })
}

// Compare the engine's decimal metres at a common scale. Floating subtraction
// puts 30 - 29.85 just below the inclusive 0.5% boundary.
function decimal(value) {
  const [digits, power] = value.toExponential().split('e')
  const integer = digits.replace('.', '')
  return { units: BigInt(integer), exponent: Number(power) - integer.length + 1 }
}

function scaledDifference(total, base) {
  const a = decimal(total), b = decimal(base)
  const exponent = Math.min(a.exponent, b.exponent)
  const control = b.units * 10n ** BigInt(b.exponent - exponent)
  const delta = a.units * 10n ** BigInt(a.exponent - exponent) - control
  return { delta, control, exponent }
}

function savingShare(total, base) {
  const { delta, control } = scaledDifference(total, base)
  // One tenth of a percent is one thousandth of the base. Round only once.
  const tenths = (-delta * 1000n + control / 2n) / control
  return vi(Number(tenths) / 10, 1)
}

function compare(items) {
  const [base] = items
  let winner = base
  for (const it of items) {
    if (it.total_m === null) {
      it.verdict = 'none'
    } else if (base.total_m === null) {
      it.verdict = 'unclear'
    } else {
      const { delta, control, exponent } = scaledDifference(it.total_m, base.total_m)
      const magnitude = delta < 0n ? -delta : delta
      const unclear = delta === 0n || magnitude * UNCLEAR_DENOMINATOR < control
      it.delta_m = Number(`${delta}e${exponent}`)
      it.verdict = unclear ? 'unclear' : delta < 0n ? 'less' : 'more'
      if (it.total_m < winner.total_m) winner = it
    }
  }
  if (base.total_m === null) return null
  return winner.verdict === 'unclear' ? base.id : winner.id
}

function countChange(name, before, after) {
  if (before === after) return null
  return after > before ? `${name} tăng từ ${vi(before)} lên ${vi(after)}` :
    `${name} giảm từ ${vi(before)} xuống ${vi(after)}`
}

function conclusion(run, minutes) {
  const [base, ...others] = run.items
  const winner = run.items.find(it => it.id === run.best)
  const uncertain = others.some(it => it.verdict === 'unclear')
  const lines = []
  if (!winner) {
    lines.push('Chưa có kết quả gốc để so sánh.')
  } else if (!others.some(it => it.total_m !== null)) {
    lines.push(others.length ? 'Không có phương án nào cho kết quả hợp lệ.' :
      `${base.label} cần ${vi(base.total_m, 2)} m vải.`)
  } else if (winner === base) {
    lines.push(`Nên giữ nguyên thiết lập: ${vi(base.total_m, 2)} m, chưa phương án nào ít vải hơn rõ rệt.`)
  } else {
    const saved = -winner.delta_m
    const share = savingShare(winner.total_m, base.total_m)
    lines.push(`${winner.label} dùng ít vải nhất: ${vi(winner.total_m, 2)} m, ít hơn ${vi(saved, 2)} m (${share}%) so với khi giữ nguyên thiết lập.`)
    const warning = modeWarning(base.settings, winner.settings)
    const spreads = countChange('Số bàn trải', base.spreads, winner.spreads)
    const markers = countChange('Số sơ đồ', base.markers, winner.markers)
    if (spreads && markers && warning && uncertain) {
      // Leave room for both fabric instructions and the search-time caveat.
      lines.push(`${spreads}, ${markers.toLowerCase()}.`)
    } else {
      if (spreads) lines.push(spreads + '.')
      if (markers) lines.push(markers + '.')
    }
    if (warning) {
      lines.push(warning)
      let compatible = base
      for (const it of others) {
        if (it.verdict === 'less' && it.total_m < compatible.total_m &&
            !modeWarning(base.settings, it.settings)) compatible = it
      }
      lines.push(compatible === base ? 'Nếu vải có tuyết, nên giữ nguyên thiết lập.' :
        `Nếu vải có tuyết, chọn ${compatible.label}: ít hơn ${vi(-compatible.delta_m, 2)} m.`)
    }
  }
  if (uncertain) lines.push(`Mỗi lượt chỉ tìm trong ${vi(minutes)} phút, chạy lâu hơn có thể khác.`)
  return lines.join(' ')
}

function lostContact(it) {
  Object.assign(it, { state: 'failed', error: 'Không thể lấy tiến độ kế hoạch.',
    total_m: null, markers: null, spreads: null, efficiency: null })
  return false
}

export function createRuns(engine, pollMs, signal, { goalRunningMs, goalQueuedMs = 600000 } = {}) {
  const requests = new Map()
  const runs = new Map()

  async function pollPlan(it, goalMinutes) {
    let failures = 0
    const remaining = goalMinutes && { queued: goalQueuedMs, running: goalRunningMs ?? (goalMinutes + 2) * 60000 }
    let since = performance.now()
    const pending = () => it.state === 'running' || it.state === 'queued'
    while (!signal.aborted && pending()) {
      const previous = it.state
      try {
        update(it, await engine('/plans/' + it.plan_id))
        failures = 0
      } catch {
        if (++failures === 15) return lostContact(it)
      }
      if (remaining && pending()) {
        // Engine elapsed_s includes queue time. Keep separate cumulative clocks
        // so a state change or a transient read error cannot reset a deadline.
        const now = performance.now()
        remaining[previous] -= now - since
        since = now
        if (remaining[previous] <= 0) return lostContact(it)
      }
      if (pending()) await delay(pollMs, undefined, { signal })
    }
    return true
  }

  // Each plan owns its retry clock. Only the final comparison waits for the others.
  async function monitor(run, minutes) {
    await Promise.all(run.items.map(it => pollPlan(it)))
    if (!signal.aborted) {
      run.best = compare(run.items)
      run.conclusion = conclusion(run, minutes)
      run.state = 'done'
    }
  }

  async function startPlan(it, { plan_id, order_id, order_name, minutes = 1 }) {
    it.state = 'queued'
    const path = plan_id ? `/plans/${plan_id}/rerun` : '/plans'
    const body = { ...it.settings, max_minutes: minutes }
    if (!plan_id) {
      body.order_id = order_id
      if (order_name) body.order_name = order_name.trim()
    }
    try {
      const result = await engine(path, body)
      if (!validId(result?.plan_id)) throw new Error()
      it.plan_id = result.plan_id
      return true
    } catch (error) {
      it.state = 'failed'
      it.error = error?.engineError || 'Không thể khởi động kế hoạch.'
      // A gateway can return error text after the engine accepted a start.
      return error?.engineStatus >= 400 && error.engineStatus < 500 &&
        typeof error.engineError === 'string' && !!error.engineError.trim()
    }
  }

  // One owner advances only the approved list. Unknown engine state ends
  // the chain because another start could overlap a still-running plan.
  async function pursue(run, body) {
    const { minutes = 1 } = body
    const [base] = run.items
    let limit = null, lowest = null, winner = null
    let contact = true
    for (const it of run.items) {
      if (signal.aborted) return
      contact = await startPlan(it, body) && await pollPlan(it, minutes)
      if (signal.aborted) return
      if (!contact) break
      const total = it.total_m === null ? null : centimetres(it.total_m)
      if (it === base) limit = goalLimit(run.goal, total)
      if (total !== null && (lowest === null || total < lowest)) {
        lowest = total
        winner = it
      }
      if (limit === null) break
      if (total !== null && total <= limit) {
        run.reached_id = it.id
        break
      }
    }
    for (const it of run.items) {
      if (it.state === 'waiting') it.state = 'skipped'
    }
    compare(run.items)
    run.best = run.reached_id ?? winner?.id ?? null
    const warning = winner && modeWarning(base.settings, winner.settings)
    run.conclusion = contact ? goalConclusion(run, minutes, limit, warning) :
      'Mình mất liên lạc với phần mềm tính nên dừng ở đây.'
    run.state = 'done'
  }

  async function start(body) {
    const { minutes = 1, goal } = body
    // An automatic or older limit never reaches the engine above the organisers' caps.
    // Compare and name what really runs, and run each different setting once.
    const base = capped(body.base)
    const scenarios = []
    for (const s of body.scenarios) {
      const settings = capped(s.settings)
      if ([base, ...scenarios.map(k => k.settings)].every(k => differences(k, settings).length)) scenarios.push({ ...s, settings })
    }
    const run_id = randomUUID()
    const items = [item('base', base, scenarios.length ? 'Giữ nguyên thiết lập' : 'Thiết lập này'), ...scenarios.map(s =>
      item(s.id, s.settings, differences(base, s.settings).map(d => d.label).join(', ') || 'Giữ nguyên thiết lập'))]
    const run = { state: 'running', items, best: null, reached_id: null, conclusion: null }
    runs.set(run_id, run)
    if (goal) {
      run.goal = goal
      for (const it of items) it.state = 'waiting'
      pursue(run, body).catch(() => {
        if (signal.aborted) return
        for (const it of items) {
          if (it.state === 'waiting') it.state = 'skipped'
          if (it.state === 'queued' || it.state === 'running') lostContact(it)
        }
        run.state = 'done'
        run.conclusion = 'Mình mất liên lạc với phần mềm tính nên dừng ở đây.'
      })
      return { run_id }
    }
    for (const it of items) await startPlan(it, body)
    monitor(run, minutes).catch(() => {
      if (!signal.aborted) Object.assign(run, { state: 'done',
        conclusion: 'Chưa có kết quả gốc để so sánh.' })
    })
    return { run_id }
  }

  return {
    get: id => runs.get(id),
    submit(body) {
      if (!validRun(body)) return null
      const id = body.request_id.toLowerCase()
      if (!requests.has(id)) requests.set(id, start(body))
      return requests.get(id)
    },
  }
}
