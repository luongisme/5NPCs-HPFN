import { useLayoutEffect, useRef, useState } from "react"
import { gainOf, gainText, watchResults } from "./motion"
import type { Marker } from "./store"

// Chỉ so hai lần máy trả kết quả cho cùng nguồn. Không đếm từng bước kéo hay sửa tay.
export function useGain(source: string | undefined, value: number | undefined, visible = true) {
  const previous = useRef({ source, value })
  const [text, setText] = useState("")
  useLayoutEffect(() => {
    const last = previous.current
    previous.current = { source, value }
    const next = visible && source && source === last.source && !document.hidden ? gainText(last.value, value) : ""
    return showBriefly(next, setText)
  }, [source, value, visible])
  return text
}

function showBriefly(next: string, setText: (text: string) => void) {
  setText(next)
  if (!next) return
  function clear() {
    clearTimeout(timer)
    document.removeEventListener("visibilitychange", hide)
  }
  function hide() {
    clear()
    setText("")
  }
  document.addEventListener("visibilitychange", hide)
  const timer = setTimeout(hide, 2500)
  return clear
}

export function Gain({ text }: { text: string }) {
  return <span role="status" className="inline-flex align-middle">
    {text && <span className="ml-1.5 rounded bg-good-soft px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-good">{text}</span>}
  </span>
}

export function MarkerGain({ marker }: { marker: Marker }) {
  const { id, option, items } = marker
  // Mỗi kết quả chỉ báo một lần. Sửa, khóa, hoàn tác hay đổi hình đều tắt nhãn và không gọi lại nhãn cũ.
  const pending = useRef<{ items: Marker["items"]; text: string } | undefined>(undefined)
  const [text, setText] = useState("")
  useLayoutEffect(() => watchResults(result => {
    if (result.id === id && result.option === option && result.server) pending.current = { items: result.items, text: gainOf(items, result.items) }
  }), [id, option, items])
  // Kết quả của kế hoạch đã có nhãn ở dòng tiến độ, không báo hai số khác nhau cùng lúc.
  const fromPlan = !!option && !marker.detached && !marker.dirty
  useLayoutEffect(() => {
    const next = pending.current
    pending.current = undefined
    return showBriefly(next?.items === items && !fromPlan && !document.hidden ? next.text : "", setText)
  }, [items, fromPlan])
  return <Gain text={text} />
}
