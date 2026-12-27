import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export function object(properties) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false }
}

export function choice(values, nullable = false) {
  return nullable ? { type: ['string', 'null'], enum: [...values, null] } : { type: 'string', enum: values }
}

// Validate the same restricted schema sent to Responses, even for completed messages.
function matches(value, schema) {
  if (schema.enum) return schema.enum.includes(value)
  if (schema.type === 'array') return Array.isArray(value) && value.length <= (schema.maxItems ?? Infinity) &&
    value.every(v => matches(v, schema.items))
  if (schema.type === 'object') {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
      Object.keys(value).length === schema.required.length &&
      schema.required.every(k => Object.hasOwn(value, k) && matches(value[k], schema.properties[k]))
  }
  return typeof value === schema.type
}

const max_output_tokens = 1500
export const pricedModel = 'gpt-6-luna'
// One accounting unit is $0.0000001. Input costs one unit per token, output five.
const units = 10_000_000
const charge = (input, output) => input + 5 * output
function cap(usd) {
  if (!Number.isFinite(usd) || usd < 0) return 0
  // Shift the decimal exponent before flooring. 0.0025007 * 1e7 falls just below 25007.
  const [digits, exponent] = usd.toExponential().split('e')
  return Math.floor(Number(digits + 'e' + (Number(exponent) + Math.log10(units))))
}

function booked(usage, reservation) {
  const { input_tokens: i, output_tokens: o } = usage ?? {}
  return Number.isSafeInteger(i) && i >= 0 && Number.isSafeInteger(o) && o >= 0
    ? charge(i, o) : reservation
}

function decode(data, schema, apiKey) {
  if (data.status !== 'completed' || data.error) throw new Error('Provider failed')
  const messages = data.output.filter(item => item.type === 'message')
  const content = messages[0]?.content
  if (messages.length !== 1 || content?.length !== 1 || content[0].type !== 'output_text') {
    throw new Error('Invalid message')
  }
  const parsed = JSON.parse(content[0].text)
  if (JSON.stringify(parsed).includes(apiKey) || !matches(parsed, schema)) throw new Error('Invalid output')
  return parsed
}

export function provider({ apiKey, model, baseUrl, timeoutMs = 20000, spendFile, maxTotal, maxQuestion },
  primary) {
  const disabled = model !== pricedModel ? 'model' : !apiKey ? 'no_key' : null
  if (disabled === 'model') console.error('Model AI này chưa có giá nên chưa bật.')
  const total = cap(maxTotal)
  const limit = cap(maxQuestion)
  let spent = 0
  let damaged = false
  function refreshSpend() {
    try {
      const { spent_usd } = JSON.parse(readFileSync(spendFile, 'utf8'))
      if (!Number.isFinite(spent_usd) || spent_usd < 0) throw new Error('Invalid spend')
      spent = Math.max(spent, Math.round(spent_usd * units))
    } catch (error) {
      if (error.code !== 'ENOENT') damaged = true
    }
  }
  refreshSpend()

  // Reserve synchronously before yielding to fetch. A crash keeps the conservative charge.
  function book(delta) {
    spent += delta
    try {
      mkdirSync(dirname(spendFile), { recursive: true })
      writeFileSync(spendFile + '.tmp', JSON.stringify({ spent_usd: spent / units }))
      renameSync(spendFile + '.tmp', spendFile)
    } catch {
      damaged = true
    }
  }

  function prepare(input, { name, schema, instructions } = primary) {
    const body = JSON.stringify({
      model, store: false, instructions, input: [{ role: 'user', content: JSON.stringify(input) }],
      reasoning: { effort: 'low' }, max_output_tokens,
      text: { format: { type: 'json_schema', name, strict: true, schema } },
    })
    return { body, reservation: charge(Buffer.byteLength(body), max_output_tokens) }
  }

  const minimum = prepare(primary.minimumInput).reservation
  const exhausted = (reservation, cost) => damaged || cost + reservation > limit || spent + reservation > total
  function health() {
    const reason = disabled ?? (exhausted(minimum, 0) ? 'budget' : null)
    return { ready: !reason, reason, model, spent_usd: (damaged ? total : spent) / units, cap_usd: total / units }
  }

  function question() {
    let cost = 0
    async function call(input, check, format = primary, deadline) {
      if (disabled) throw new Error('ai_off')
      const { body, reservation } = prepare(input, format)
      for (let attempt = 0; attempt < 2; attempt++) {
        deadline?.throwIfAborted()
        refreshSpend()
        if (exhausted(reservation, cost)) throw new Error('ai_budget')
        book(reservation)
        if (damaged) throw new Error('ai_budget')
        let data, status
        try {
          const res = await fetch(baseUrl.replace(/\/$/, '') + '/responses', {
            method: 'POST', redirect: 'error', signal: deadline ?? AbortSignal.timeout(timeoutMs),
            headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json' },
            body,
          })
          status = res.status
          data = await res.json()
        } catch {
          // Missing usage costs the full reservation. Do not expose provider errors.
        }
        const actual = booked(data?.usage, reservation)
        cost += actual
        book(actual - reservation)
        if (status && status !== 200) {
          if (status === 429 || status >= 500) continue
          break
        }
        try {
          return check(decode(data, format.schema, apiKey))
        } catch {
          // Retry once for unreadable or ungrounded output.
        }
      }
      throw new Error('ai_down')
    }
    return { call, get cost() { return cost / units } }
  }
  return { health, question }
}
