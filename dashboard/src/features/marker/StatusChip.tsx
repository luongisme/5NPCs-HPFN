import type { Status } from "./store"

export const statusNames: Record<Status, string> = {
  running: "Đang chạy", done: "Đã giác",
}
const tones: Record<Status, string> = {
  running: "bg-accent text-on-accent",
  done: "bg-accent-soft text-accent",
}
export function StatusChip({ status }: { status: Status }) {
  return <span className={`inline-block rounded border border-transparent px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${tones[status]}`}>{statusNames[status]}</span>
}
