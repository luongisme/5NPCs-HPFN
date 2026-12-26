import type { OrderPreview } from "./api"

type Props = {
  preview: OrderPreview, busy: boolean, error: string
  onDismiss: () => void, onCreate: () => void
}

const format = (value: number) => value.toLocaleString("vi-VN", { maximumFractionDigits: 12 })

export default function OrderChange({ preview, busy, error, onDismiss, onCreate }: Props) {
  const { before, after } = preview
  const old = new Map(before.order.map(row => [row.size, row.quantity]))
  const next = new Map(after.order.map(row => [row.size, row.quantity]))
  const sizes = [...new Set([...old.keys(), ...next.keys()])].filter(size => old.get(size) !== next.get(size))
  return <section aria-label="Thay đổi đơn hàng"
    className="grid min-w-0 gap-3 rounded-lg border border-(--border) bg-(--surface) p-3 wrap-anywhere sm:p-4">
    <ul className="grid gap-1 font-medium tabular-nums">
      {before.width !== after.width && <li>Khổ vải {format(before.width)} mm → {format(after.width)} mm</li>}
      {sizes.map(size => <li key={size}>
        Cỡ {size} {old.has(size) ? format(old.get(size)!) : "chưa có"} → {next.has(size) ? format(next.get(size)!) : "bỏ"}
      </li>)}
    </ul>
    <p className="text-sm text-(--fg-muted)">Đơn gốc giữ nguyên.</p>
    {error && <p role="alert">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <button disabled={busy} onClick={onDismiss}>Bỏ qua</button>
      <button className="primary" disabled={busy} onClick={onCreate}>Tạo đơn mới</button>
    </div>
  </section>
}
