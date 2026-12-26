import type { Status } from "./store"

export const statusNames: Record<Status, string> = {
  new: "Chưa giác", queued: "Chờ chạy", running: "Đang chạy", done: "Đã giác", review: "Chờ duyệt", approved: "Đã duyệt",
}
const tones: Record<Status, string> = {
  new: "bg-panel text-muted", queued: "bg-panel text-muted", running: "bg-accent text-on-accent",
  done: "bg-accent-soft text-accent", review: "bg-warn-soft text-warn", approved: "bg-good-soft text-good",
}
export function StatusChip({ status }: { status: Status }) {
  return <span className={`inline-block rounded border border-transparent px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${tones[status]}`}>{statusNames[status]}</span>
}
