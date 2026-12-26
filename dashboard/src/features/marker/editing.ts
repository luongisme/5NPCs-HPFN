import { checkMarker, saveMarker, startRenest, waitNest, type LayoutOwner } from "../../lib/api"
import { pieces } from "../../demo/orders"
import { findProblems, isValid } from "./layout"
import { fromPlacements, toPlacements } from "./placements"
import { readyOrder } from "./server"
import {
  activeMarker, applyRenest, editLimits, getState, blockedReason, modes, patch, planOwner, saveHand, signature, toast, updateWork, type Marker,
} from "./store"

const problem = (e: unknown) => e instanceof Error ? e.message : "Không kiểm tra được sơ đồ."
const ratioOf = (m: Marker) => Object.entries(m.ratio).map(([size, sets]) => ({ size, sets }))
const find = (id: string) => getState().markers.find(m => m.id === id)

async function owner(m: Marker): Promise<LayoutOwner> {
  const plan_id = planOwner(m)
  if (plan_id) return { plan_id }
  const mode = modes[getState().settings[m.code].direction]
  return { order_id: (await readyOrder(m.code)).order_id, mode }
}

// Mỗi lần thả tạo một lượt kiểm tra. Chỉ lượt còn gắn với bản chỉnh mới được trả kết quả.
// Đã chặn phản hồi muộn. Kiểm tiếp với máy thi khi đổi đơn giữa hai lượt.
const pending = new Map<string, ReturnType<typeof setTimeout>>()
export function scheduleCheck(id: string) {
  const m = find(id)
  if (!m) return
  const validation = {}, input = signature(m.code)
  patch(current => ({ ...current, validation }), id)
  const fresh = () => find(id)?.validation === validation && find(id)?.items === m.items && signature(m.code) === input
  clearTimeout(pending.get(id))
  pending.set(id, setTimeout(async () => {
    pending.delete(id)
    if (!fresh()) return
    try {
      const who = await owner(m)
      if (!fresh()) return
      const result = await checkMarker(who, ratioOf(m), toPlacements(m.items))
      if (fresh()) patch(current => ({ ...current, validation: { result } }), id)
    } catch (error) {
      if (fresh()) patch(current => ({ ...current, validation: { error: problem(error) } }), id)
    }
  }, 300))
}

export async function saveEdit() {
  const s = getState(), m = activeMarker(s)
  const reason = blockedReason("save", s)
  if (reason) return toast(reason)
  const { code, items, markerId, option, validation } = m, work = s.work[code]
  const plan = planOwner(m), ratio = ratioOf(m), placements = toPlacements(items)
  if (!plan || !option) {
    const checked = validation?.result
    if (!checked?.ok || placements.length !== items.length || !isValid(findProblems(pieces, items, m.settings))) {
      if (!validation || validation.error) scheduleCheck(m.id)
      return toast("Cần máy chủ xác nhận sơ đồ hợp lệ trước khi lưu.")
    }
    saveHand(m, { marker_id: markerId, ratio, placements, spreads: [], length_m: checked.length_m, efficiency: checked.efficiency }, true)
    return
  }
  updateWork(code, { busy: true, saving: true, error: work.paused ? work.error : undefined })
  try {
    const detail = await saveMarker(plan, option, markerId, ratio, placements)
    if (getState().work[code].ticket !== work.ticket) return
    const data = detail.markers.find(row => row.marker_id === markerId)
    if (!data) throw Error("Không tìm thấy sơ đồ đã lưu.")
    const { markers, spreads, total_m, efficiency } = detail.metrics
    const options = work.status!.options.map(row => row.key !== option ? row :
      { ...row, markers, spreads, total_m, efficiency, valid: true, edited: true })
    const best = options.filter(row => row.valid).sort((a, b) => a.total_m - b.total_m)[0]?.key ?? null
    const now = getState(), limits = editLimits(now.limits[code], detail.proposed)
    updateWork(code, { detail, error: work.paused ? "Mất kết nối với máy tính toán" : undefined,
      status: { ...work.status!, options, proposed: detail.proposed, best } }, {
      choices: { ...now.choices, [plan]: option },
      markers: now.markers.map(row => row.code === code && row.option === option
        ? { ...row, settings: { ...row.settings, ...limits } } : row),
    })
    saveHand(m, data, false)
  } catch (error) {
    if (getState().work[code].ticket === work.ticket) updateWork(code, { error: problem(error) })
  } finally {
    if (getState().work[code].ticket === work.ticket) updateWork(code, { busy: false, saving: false })
  }
}

export async function renest(seconds?: number) {
  const s = getState(), m = activeMarker(s)
  const reason = blockedReason("renest", s)
  if (reason) return toast(reason)
  const { code, id, items } = m, ticket = s.work[code].ticket
  const current = () => getState().work[code].ticket === ticket && find(id)?.items === items
  updateWork(code, { busy: true, nesting: true, error: undefined, elapsed: undefined })
  try {
    const who = await owner(m)
    if (!current()) return
    const placed = toPlacements(items)
    const maxSeconds = Math.min(300, Math.max(5, Math.round(seconds ?? m.settings.maxSeconds)))
    const { nest_id } = await startRenest(who, ratioOf(m), placed, maxSeconds)
    const data = await waitNest(nest_id, undefined, elapsed => {
      if (current()) updateWork(code, { elapsed })
    })
    if (!current()) return
    applyRenest(m, data, fromPlacements(code, data.placements, items), maxSeconds)
  } catch (error) {
    if (current()) updateWork(code, { error: problem(error) })
  } finally {
    if (getState().work[code].ticket === ticket) updateWork(code, { busy: false, nesting: false })
  }
}
