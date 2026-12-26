import { useEffect, useRef, type ReactNode } from "react"
import { X } from "lucide-react"

/** Khung mở từ thanh trên cùng. Màn hình rộng thì đứng cạnh trang, hẹp hơn thì phủ lên bên phải. `data-focus` đánh dấu chỗ nhận con trỏ khi mở. */
export function SidePanel({ title, note, onClose, children }: { title: string; note: string; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    const before = document.activeElement, focus = panel.current!.querySelector<HTMLElement>("[data-focus]") ?? panel.current!
    focus.focus()
    return () => { if (document.activeElement === document.body && before instanceof HTMLElement) before.focus() }
  }, [])
  return <aside ref={panel} tabIndex={-1} aria-label={title} onKeyDown={e => { if (e.key === "Escape") onClose() }}
    className="workbench fixed top-[var(--bar-height)] right-0 bottom-0 z-10 flex w-full animate-panel flex-col border-l border-line bg-surface shadow-xl outline-none sm:w-96
      min-[1600px]:sticky min-[1600px]:h-[calc(100dvh-var(--bar-height))] min-[1600px]:shrink-0 min-[1600px]:shadow-none">
    <div className="flex items-start justify-between gap-3 border-b border-line py-3 pr-3 pl-5">
      <div><h2 className="text-[17px]">{title}</h2><p className="text-xs text-muted">{note}</p></div>
      <button type="button" aria-label={`Đóng ${title.toLowerCase()}`} onClick={onClose}
        className="grid size-9 shrink-0 place-items-center rounded text-muted hover:bg-panel hover:text-ink"><X className="size-4.5" aria-hidden="true" /></button>
    </div>
    {children}
  </aside>
}
