import { noPlan } from './choose.mjs'
import { centimetres } from './goal.mjs'
import { vi } from './numbers.mjs'

const positive = n => Number.isSafeInteger(n) && n > 0
// Drop float noise, so an exact half such as 0,525 rounds up.
const clean = n => Number(n.toFixed(9))

// Keep raw measurements for shares and for detecting edits before drawing.
// Only the sorting key and the displayed measurements use centimetre rounding.
function rank(detail) {
  const markers = detail?.markers
  if (!Array.isArray(markers) || !markers.length || markers.length !== detail.metrics?.markers) {
    throw new Error('engine_down')
  }
  const ids = new Set()
  let total = 0
  const ranked = markers.map(marker => {
    const { marker_id, length_m, efficiency, spreads, ratio } = marker ?? {}
    if (!positive(marker_id) || ids.has(marker_id) || !Number.isFinite(length_m) || length_m <= 0 ||
        !Number.isFinite(efficiency) || efficiency < 0 || efficiency > 100 ||
        !Array.isArray(spreads) || !spreads.length || !spreads.every(positive) ||
        !Array.isArray(ratio) || !ratio.length ||
        !ratio.every(r => typeof r?.size === 'string' && r.size.trim() && positive(r.sets))) {
      throw new Error('engine_down')
    }
    ids.add(marker_id)
    const sets = ratio.map(r => r.sets + ' ' + r.size).join(' · ')
    const plies = spreads.reduce((sum, n) => sum + n, 0)
    const waste_m = clean(plies * length_m * (100 - efficiency) / 100)
    total += waste_m
    if (!positive(plies) || !Number.isFinite(total)) throw new Error('engine_down')
    return { key: centimetres(waste_m), row: { marker_id, sets, plies, length_m, efficiency, waste_m } }
  })
  ranked.sort((a, b) => Number(b.key - a.key) || b.row.plies - a.row.plies || a.row.marker_id - b.row.marker_id)
  return { rows: ranked.map(item => item.row), total }
}

function describe(option, rows, total, winner) {
  const lead = 'Phương án ' + option
  if (!winner) return lead + ' không có vải thừa.'
  const { marker_id, plies, waste_m } = winner
  const saving = `Sơ đồ này trải tổng cộng ${vi(plies)} lớp, nên rút ngắn được 1 cm là bớt ${vi(plies / 100)} m vải.`
  const amount = vi(waste_m, 2) + ' m'
  if (rows.length === 1) return `${lead} chỉ có một sơ đồ, làm thừa ${amount} vải. ${saving}`
  const share = vi(clean(waste_m * 100 / total), 1)
  const lowest = rows.reduce((a, b) => b.efficiency < a.efficiency ? b : a)
  const contrast = lowest === winner ? '' :
    ` Sơ đồ ${lowest.marker_id} có hiệu suất thấp nhất (${vi(lowest.efficiency, 2)}%) nhưng chỉ làm thừa ${vi(lowest.waste_m, 2)} m.`
  return `${lead}: sơ đồ ${marker_id} làm thừa nhiều vải nhất, ${amount}, bằng ${share}% lượng vải thừa của cả phương án. ` +
    `${saving}${contrast} Nên chỉnh sơ đồ ${marker_id} trước.`
}

export async function waste({ option: named, ...reply }, plan_id, loadPlan) {
  const clarify = message => ({ ...reply, intent: 'clarify', message })
  const plan = await loadPlan()
  if (!['done', 'stopped'].includes(plan?.state) || !Array.isArray(plan.options)) return clarify(noPlan)
  const valid = plan.options.filter(o => o?.valid === true && ['A', 'B', 'C'].includes(o.key))
  if (!valid.length) return clarify(noPlan)
  const option = named ?? plan.best
  if (!valid.some(o => o.key === option)) {
    return clarify(named ? `Phương án ${named} chưa có kết quả hợp lệ.` : noPlan)
  }
  const detail = await loadPlan('/options/' + option)
  if (detail === undefined) return clarify(noPlan)
  const { rows, total } = rank(detail)
  const winner = total < 0.005 ? null : rows[0]
  const values = { phuong_an: [option, 'chữ cái phương án đang xem', winner ? '' : 'không có vải thừa'] }
  if (winner) {
    values.so_do = [vi(winner.marker_id), 'mã sơ đồ thừa nhiều vải nhất']
    values.so_met = [vi(winner.waste_m, 2) + ' m', 'vải thừa của sơ đồ đó']
    values.so_lop = [vi(winner.plies) + ' lớp', 'tổng số lớp']
    values.hieu_suat = [vi(winner.efficiency, 2) + '%', 'hiệu suất sơ đồ đó']
  }
  const wording = { values, required: winner ? ['so_do'] : ['phuong_an'], options: [option] }
  return { ...reply, wording, message: describe(option, rows, total, winner), title: 'Vải thừa theo sơ đồ',
    plan_id, option, marker_id: winner?.marker_id ?? null, rows }
}
