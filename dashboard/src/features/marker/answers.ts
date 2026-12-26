import { planNames, type PlanKey } from "./cutplan"
import { amountsText, meters, num, percent, ratioText } from "./format"
import { efficiencyOf, findProblems, isValid, lengthOf, problemText, setsPerPly, usableWidth } from "./layout"
import { markerHash } from "./place"
import { summarize } from "./presets"
import { activeMarker, missingPlans, planMetrics, readyRuns, statusOf, type State } from "./store"
import { defaultPair, savings, usage } from "./usage"
import { money } from "../../lib/format"
import { orderOf, pieces } from "../../demo/orders"

export type Reply = { text: string; link?: { label: string; hash: string } }

export const suggestions = ["Sơ đồ này đạt bao nhiêu?", "Phương án nào ít vải hơn?", "Tốn bao nhiêu tiền vải?", "Sơ đồ nào chưa duyệt?"]

const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d")

/** Chủ đề đứng trước được chọn trước, vì câu hỏi về tiền hay phương án cũng thường có chữ sơ đồ, đơn. */
const topics: [RegExp, (state: State) => Reply][] = [
  [/\b(tien|gia|chi phi|tiet kiem)\b/, cost],
  [/\b(phuong an|khuon|ban trai|ban cat|may ban)\b/, plans],
  [/\b(duyet)\b/, reviews],
  [/\b(loi|hop le|chong|sai|thieu)\b(?! nhuan)/, problems],
  [/\b(don|dat hang|so luong|kho|chieu vai)\b/, order],
  [/\b(so do|hieu suat|dat|dai|dinh muc|tom tat|vai)\b/, summary],
]

/**
 * Trả lời theo từ khóa, bằng số liệu đang có trên màn hình. Đây là chỗ thay bằng lời gọi mô hình khi nối máy chủ:
 * nhận câu hỏi và trạng thái, trả về một câu và có thể kèm đường dẫn tới trang liên quan.
 */
export function answer(question: string, state: State): Reply {
  const topic = topics.find(([words]) => words.test(plain(question)))
  return topic ? topic[1](state)
    : { text: "Tôi chưa trả lời được câu này. Bản thử mới biết về sơ đồ đang mở, lỗi trên sơ đồ, phương án cắt, tiền vải, đơn hàng và việc duyệt." }
}

function summary(state: State): Reply {
  const marker = activeMarker(state), { name, code, items, settings, ratio, plies } = marker
  const placed = items.filter(i => i.placed).length, length = lengthOf(pieces, items), sets = setsPerPly(ratio)
  if (!placed) return { text: `${name} của mã ${code} chưa giác. Bấm Giác tự động để xếp ${items.length} chi tiết.`, link: { label: "Mở sơ đồ", hash: markerHash(marker.id) } }
  const efficiency = percent(efficiencyOf(pieces, items, length, usableWidth(settings)))
  const norm = placed === items.length ? ` Định mức ${meters((length + settings.endLoss) / sets)} m mỗi sản phẩm, trải ${num(plies)} lớp được ${num(plies * sets)} sản phẩm.` : ""
  return {
    text: `${name} của mã ${code} (${ratioText(ratio)}) đạt hiệu suất ${efficiency}, dài ${meters(length)} m, đã đặt ${placed}/${items.length} chi tiết.${norm}`,
    link: { label: "Mở sơ đồ", hash: markerHash(marker.id) },
  }
}

function problems(state: State): Reply {
  const { id, name, items, settings } = activeMarker(state), found = findProblems(pieces, items, settings)
  const waiting = items.filter(i => !i.placed).length, link = { label: "Mở sơ đồ", hash: markerHash(id) }
  if (!isValid(found)) return { text: `${name} chưa hợp lệ: ${problemText(found, settings)}. Các chi tiết này được tô đỏ trên sơ đồ.`, link }
  if (waiting) return { text: `${name} chưa có lỗi vị trí, nhưng còn ${waiting} chi tiết chưa đặt.`, link }
  return { text: `${name} hợp lệ: không chồng lấn, không vượt khổ, đủ ${items.length} chi tiết.` }
}

function plans(state: State): Reply {
  const { id, code, settings } = activeMarker(state), missing = missingPlans(code, state.ordered[code], settings)
  if (missing) return { text: missing, link: { label: "Mở Đơn, rập, vải", hash: markerHash(id, { step: "order" }) } }
  const keys = Object.keys(planNames) as PlanKey[], rows = keys.map(key => ({ key, ...planMetrics(state.markers, code, key, settings) }))
  const [least, most] = [...rows].sort((a, b) => a.spread - b.spread), shown = (metres: number) => Math.round(metres * 10) / 10
  return {
    // Trừ sau khi làm tròn để khớp với số mét ghi ngay sau đó.
    text: `${planNames[least.key]} ít vải hơn ${num(shown(most.spread) - shown(least.spread), 1)} m. `
      + rows.map(r => `${planNames[r.key]}: ${num(r.spread, 1)} m vải, ${r.sheets} sơ đồ, ${r.tables} bàn, hiệu suất ${percent(r.efficiency)}.`).join(" "),
  }
}

function cost(state: State): Reply {
  const marker = activeMarker(state), { id, code, name, plies, ratio } = marker, price = state.prices[code]
  if (!price) return { text: `Mã ${code} chưa có giá vải. Nhập giá rồi hỏi lại, tôi sẽ tính theo sơ đồ đang mở.`, link: { label: "Nhập giá vải", hash: markerHash(id, { step: "price" }) } }
  const { chosen, other } = defaultPair(readyRuns(marker), marker.review?.run)
  if (!chosen) return { text: `${name} chưa có lần giác hợp lệ nên chưa tính được tiền vải.`, link: { label: "Mở sơ đồ", hash: markerHash(id) } }
  const about = (value: number, step: number) => money(Math.round(value / step) * step)
  const { total } = usage(marker, chosen), sets = plies * setsPerPly(ratio), saved = other && savings(usage(marker, other).total, total, price)
  return {
    text: `${name} cần ${num(total, 1)} m vải cho ${num(sets)} sản phẩm, khoảng ${about(total * price, 1000)} với giá ${money(price)}/m, tức ${about(total * price / sets, 100)} mỗi sản phẩm.`
      + (saved && saved.money > 0 ? ` So với bản còn lại thì tiết kiệm ${money(saved.money)}.` : ""),
    link: { label: "Mở So sánh, duyệt", hash: markerHash(id, { step: "compare" }) },
  }
}

function reviews(state: State): Reply {
  const { id, code } = activeMarker(state), mates = state.markers.filter(m => m.code === code), names = (list: typeof mates) => list.map(m => m.name).join(", ")
  const approved = mates.filter(m => statusOf(m) === "approved"), waiting = mates.filter(m => statusOf(m) === "review"), rest = mates.filter(m => !approved.includes(m) && !waiting.includes(m))
  if (approved.length === mates.length) return { text: `Cả ${mates.length} sơ đồ của mã ${code} đã duyệt.` }
  return {
    text: [`Mã ${code} đã duyệt ${approved.length}/${mates.length} sơ đồ.`, waiting.length && `Chờ duyệt: ${names(waiting)}.`, rest.length && `Chưa gửi duyệt: ${names(rest)}.`].filter(Boolean).join(" "),
    link: { label: "Mở So sánh, duyệt", hash: markerHash(waiting[0]?.id ?? id, { step: "compare" }) },
  }
}

function order(state: State): Reply {
  const { id, code, settings } = activeMarker(state), ordered = state.ordered[code]
  return {
    text: `Mã ${code}, ${orderOf(code).name}: đặt ${num(setsPerPly(ordered))} sản phẩm (${amountsText(ordered) || "chưa có số lượng"}). ${summarize(settings)}.`,
    link: { label: "Mở Đơn, rập, vải", hash: markerHash(id, { step: "order" }) },
  }
}
