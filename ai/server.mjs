import http from 'node:http'
import https from 'node:https'
import { fileURLToPath } from 'node:url'
import { createGzip } from 'node:zlib'
import { pricedModel, provider } from './openai.mjs'
import { understand, understanding, validSettings } from './understand.mjs'
import { validFabricPrice } from './numbers.mjs'
import { cost } from './cost.mjs'
import { advise, greet } from './advice.mjs'
import { compose } from './compose.mjs'
import { choose } from './choose.mjs'
import { waste } from './waste.mjs'
import { readOrderChange, validOrder } from './order.mjs'
import { createRuns, validId } from './runs.mjs'
import { explain, loadKnowledge, validOptions } from './knowledge.mjs'

const prefix = '/api/ai/'
const defaults = {
  apiKey: '', model: pricedModel, baseUrl: 'https://api.openai.com/v1',
  engineUrl: 'http://127.0.0.1:8090', pollMs: 1000,
  goalRunningMs: null, goalQueuedMs: 10 * 60000,
  spendFile: fileURLToPath(new URL('./logs/spend.json', import.meta.url)),
  maxQuestion: 0.01, maxTotal: 1,
}
const errors = {
  ai_off: 'Chưa cấu hình khóa AI.',
  ai_down: 'AI chưa trả lời được. Bạn thử lại sau nhé.',
  ai_budget: 'Đã hết hạn mức gọi AI.',
  engine_down: 'Không thể kết nối với máy chủ lập kế hoạch.',
  invalid: 'Yêu cầu không hợp lệ.',
  forbidden: 'Địa chỉ máy chủ không được phép.',
  not_found: 'Không tìm thấy dữ liệu yêu cầu.',
  too_large: 'Nội dung yêu cầu quá lớn.',
  content_type: 'Yêu cầu phải dùng định dạng JSON.',
}

function fail(status, code = 'invalid') {
  throw Object.assign(new Error(code), { status })
}

async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    fail(415, 'content_type')
  }
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > 65536) {
      req.resume()
      fail(413, 'too_large')
    }
    chunks.push(chunk)
  }
  let body
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  } catch {
    fail(400)
  }
  if (!body || Array.isArray(body) || typeof body !== 'object') fail(400)
  for (const id of [body.plan_id, body.order_id]) {
    if (id != null && !validId(id)) fail(400)
  }
  return body
}

// The engine sends plain files. Compress text and let browsers keep hashed files, so the page opens fast over a slow link.
function delivery(req, { statusCode, headers, rawHeaders }) {
  const type = headers['content-type'] ?? '', extra = []
  if (req.method !== 'GET' || statusCode !== 200) return { headers: rawHeaders }
  if (/\/assets\/[^/]+-[\w-]{8}\.\w+$/.test(req.url)) extra.push('cache-control', 'public, max-age=31536000, immutable')
  else if (type.startsWith('text/html')) extra.push('cache-control', 'no-cache')
  const zip = /^(text\/|application\/(json|javascript)|image\/svg)/.test(type) && Number(headers['content-length'] ?? 0) > 1024
    && !headers['content-encoding'] && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')
  const kept = zip ? rawHeaders.filter((_, i) => !/^(content-length|accept-ranges)$/i.test(rawHeaders[i - i % 2])) : rawHeaders
  if (zip) extra.push('content-encoding', 'gzip', 'vary', 'accept-encoding')
  return { headers: [...kept, ...extra], zip }
}

function proxy(req, res, target, unavailable) {
  const transport = target.protocol === 'https:' ? https : http
  const upstream = transport.request(target, {
    method: req.method, path: req.url, headers: req.headers,
  }, response => {
    response.on('error', unavailable)
    const { headers, zip } = delivery(req, response)
    res.writeHead(response.statusCode, headers)
    if (zip) response.pipe(createGzip()).pipe(res)
    else response.pipe(res)
  })
  upstream.on('error', unavailable)
  req.on('error', () => upstream.destroy())
  res.on('close', () => upstream.destroy())
  req.pipe(upstream)
}

async function listPlans(engine) {
  const rows = await engine('/plans')
  if (!Array.isArray(rows)) fail(502, 'engine_down')
  return rows
}

async function ask(body, ai, engine, index, runs, composeTimeoutMs) {
  const start = performance.now()
  const { text, previous = [], draft, plan_id, order_id, tied = false, one_way = false } = body
  const short = value => typeof value === 'string' && [...value].length <= 500
  if (typeof tied !== 'boolean' || typeof one_way !== 'boolean') fail(400)
  if (body.turn_count !== undefined && (!Number.isSafeInteger(body.turn_count) || body.turn_count < 0)) fail(400)
  if (body.option != null && !['A', 'B', 'C'].includes(body.option)) fail(400)
  if (body.approved != null && typeof body.approved !== 'boolean') fail(400)
  if (body.fabric_price != null && !validFabricPrice(body.fabric_price)) fail(400)
  if (body.order !== undefined && !validOrder(body.order)) fail(400)
  if (Object.hasOwn(body, 'run_id') && (typeof body.run_id !== 'string' ||
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(body.run_id))) fail(400)
  if (!short(text) || !text.trim() || !Array.isArray(previous) || previous.length > 2 ||
      !previous.every(p => short(p?.user) && short(p?.bot)) || (draft != null && !validSettings(draft))) fail(400)
  if (['no_key', 'model'].includes(ai.health().reason)) fail(503, 'ai_off')
  // Classify before deciding whether the selected plan is needed.
  let plan, planError, plans = []
  if (plan_id) {
    try {
      plans = await listPlans(engine)
      plan = plans.find(row => row?.plan_id === plan_id)
      if (!plan) fail(404, 'not_found')
    } catch (error) {
      planError = error
    }
  }
  const current = draft ?? (plan && { mode: plan.mode, limits: plan.limits })
  const fallback = { mode: 'set', limits: { max_sets: null, max_plies: null, table_len: null } }
  const question = ai.question()
  const request = { text, tied, one_way,
    trialPrice: tied && body.run_id ? body.fabric_price ?? null : undefined,
    previous: previous.map(({ user, bot }) => ({
    user, bot: /\p{N}/u.test(bot) || (plan?.order_name && bot.includes(plan.order_name)) ? 'Đã trả lời về đơn hàng.' : bot,
  })) }
  const valid = validSettings(current)
  let result = await understand(ai, request, valid ? current : fallback, plan, index, question).catch(error => {
    throw planError ?? error
  })
  async function loadPlan(suffix = '') {
    if (planError && planError.status !== 404) throw planError
    if (!plan) return
    try {
      return await engine('/plans/' + plan_id + suffix)
    } catch (error) {
      // The selected plan can disappear between the list and detail reads.
      if (error.engineStatus !== 404) throw error
    }
  }
  if (result.intent === 'order') {
    if (!plan_id && order_id && !body.order) fail(400)
    const source = plan_id ? await loadPlan('/order') : order_id && body.order
    if (!source) {
      result = { ...result, intent: 'clarify', message: 'Bạn chọn một kế hoạch hoặc tải đơn trước nhé.' }
    } else {
      const id = plan_id ? source.order_id : order_id
      if (!validId(id) || !validOrder(source)) fail(502, 'engine_down')
      const preview = readOrderChange(text, {
        width: source.width, order: source.order.map(({ size, quantity }) => ({ size, quantity })),
      })
      result = preview.question ? { ...result, intent: 'clarify', message: preview.question }
        : { ...result, ...preview, change: { order_id: id, ...preview.change } }
    }
  } else if (result.intent === 'cost') {
    result = await cost(result, body, loadPlan, index.get('profit')?.answer)
  } else if (result.intent === 'navigate' && result.option) {
    const valid = validOptions(await loadPlan())
    if (!valid.some(o => o.key === result.option)) delete result.option
  } else if (result.intent === 'advise') {
    if (planError && planError.status !== 404) throw planError
    result = advise(result, plan, plans, body, plan?.state === 'stopped' ? await loadPlan() : undefined)
  } else if (result.intent === 'greet') {
    result = greet(result, text)
  } else if (result.intent === 'waste') {
    result = await waste(result, plan_id, loadPlan)
  } else if (result.intent === 'choose') {
    const run = runs.get(body.run_id)
    if (tied && result.scope === 'run' && !run) fail(404, 'not_found')
    result = await choose(result, run, loadPlan)
  } else if (result.intent !== 'explain') {
    if (planError) throw planError
    if (plan && !valid) fail(502, 'engine_down')
  }
  if (result.base && !plan_id && !order_id) fail(400)
  const reply = await compose(question, request, result, composeTimeoutMs)
  return { ...reply, cost_usd: question.cost, ms: Math.round(performance.now() - start) }
}

export function createApp(config = {}) {
  const options = { ...defaults, ...config }
  const index = loadKnowledge(options.knowledgeFile)
  const ai = provider(options, understanding(index))
  const target = new URL(options.engineUrl)
  const controller = new AbortController()
  async function engine(path, body) {
    let response, data
    try {
      response = await fetch(new URL('/api/final' + path, target), {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(options.engineTimeoutMs ?? 20000)]),
        ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      })
      data = await response.json()
    } catch {
      if (response?.status === 404) throw Object.assign(new Error('engine_down'), { engineStatus: 404 })
      fail(502, 'engine_down')
    }
    if (!response.ok) {
      const error = new Error('engine_down')
      error.engineStatus = response.status
      if (typeof data?.error === 'string') error.engineError = data.error
      throw error
    }
    return data
  }
  const runs = createRuns(engine, options.pollMs, controller.signal, options)
  const server = http.createServer(async (req, res) => {
    function send(status, value) {
      if (res.destroyed || res.writableEnded) return
      if (res.headersSent) return res.destroy()
      let payload = JSON.stringify(value)
      if (options.apiKey && payload.includes(options.apiKey)) {
        payload = JSON.stringify({ error: errors.ai_down, code: 'ai_down' })
        status = 503
      }
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
      res.end(payload)
    }
    const error = (status, code) => send(status, { error: errors[code], code })
    try {
      const host = req.headers.host?.toLowerCase()
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) && !(options.publicHost && host === options.publicHost.toLowerCase())) fail(403, 'forbidden')
      if (!req.url.startsWith(prefix)) {
        return proxy(req, res, target, () => error(502, 'engine_down'))
      }
      const route = req.url.slice(prefix.length).split('?')[0]
      if (req.method === 'GET') {
        if (route === 'health') return send(200, ai.health())
        if (route === 'topics' && index.size) {
          return send(200, [...index.values()].map(({ id, group, name }) => ({ id, group, name })))
        }
        if (route.startsWith('topics/')) {
          const start = performance.now()
          let id
          try {
            id = decodeURIComponent(route.slice('topics/'.length))
          } catch {
            fail(404, 'not_found')
          }
          const topic = index.get(id)
          if (!topic) fail(404, 'not_found')
          const planId = new URL(req.url, target).searchParams.get('plan_id')
          if (planId && !validId(planId)) fail(400)
          const plan = planId && topic.live ? await listPlans(engine).then(rows => rows.find(row => row?.plan_id === planId)).catch(() => null) : null
          return send(200, { ...explain(index, [id], plan), cost_usd: 0, ms: Math.round(performance.now() - start) })
        }
        if (route.startsWith('run/')) {
          const run = runs.get(route.slice(4))
          if (run) return send(200, run)
        }
      }
      if (req.method === 'POST') {
        const body = await readBody(req)
        if (route === 'ask') return send(200, await ask(body, ai, engine, index, runs, options.composeTimeoutMs))
        if (route === 'run') {
          const run = await runs.submit(body)
          if (!run) fail(400)
          return send(200, run)
        }
      }
      fail(404, 'not_found')
    } catch (e) {
      const code = Object.hasOwn(errors, e.message) ? e.message : 'ai_down'
      error(e.status ?? (code === 'engine_down' ? 502 : 503), code)
    }
  })
  server.on('close', () => controller.abort())
  return server
}

if (import.meta.main) {
  const env = process.env
  const app = createApp({
    publicHost: env.PUBLIC_HOST,
    apiKey: env.OPENAI_API_KEY || '', model: env.OPENAI_MODEL || defaults.model,
    engineUrl: env.ENGINE_URL || defaults.engineUrl, baseUrl: env.OPENAI_BASE_URL || defaults.baseUrl,
    maxQuestion: Number(env.AI_MAX_USD_PER_QUESTION ?? defaults.maxQuestion),
    maxTotal: Number(env.AI_MAX_USD_TOTAL ?? defaults.maxTotal),
  })
  app.listen(Number(env.AI_PORT ?? 8096), '127.0.0.1')
}
