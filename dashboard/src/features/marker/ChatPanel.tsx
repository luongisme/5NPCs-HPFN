import { useEffect, useRef, useState } from "react"
import { SendHorizontal } from "lucide-react"
import { Button } from "./ui"
import { SidePanel } from "./SidePanel"
import { answer, suggestions, type Reply } from "./answers"
import { getState, setState, useEditor } from "./store"

/** Một câu trong khung chat; câu của người dùng không có `reply`. */
export type Message = { text: string; reply?: Reply }

export function ChatPanel({ onClose }: { onClose: () => void }) {
  const messages = useEditor(s => s.chat), [draft, setDraft] = useState(""), end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current!.scrollIntoView({ block: "end" }) }, [messages])
  function send(text: string) {
    if (!text.trim()) return
    const reply = answer(text, getState())
    setState({ chat: [...messages, { text: text.trim() }, { text: reply.text, reply }] })
    setDraft("")
  }
  return <SidePanel title="Trợ lý" note="Bản thử, trả lời theo số liệu đang mở. Chưa nối mô hình AI." onClose={onClose}>
    <div className="flex flex-1 flex-col overflow-y-auto px-5 py-4 text-sm">
      <div role="log" aria-label="Cuộc trò chuyện" className="flex flex-col gap-4">
        {!messages.length && <p className="text-muted">Hỏi về sơ đồ, phương án cắt, tiền vải hoặc đơn hàng của mã đang mở.</p>}
        {messages.map(({ text, reply }, i) => reply
          ? <div key={i} className="pr-6">
            <p>{text}</p>
            {reply.link && <a href={reply.link.hash} className="mt-1 inline-block font-semibold text-accent hover:underline">{reply.link.label}</a>}
          </div>
          : <p key={i} className="ml-10 self-end rounded-md bg-accent-soft px-3 py-2 break-words whitespace-pre-wrap">{text}</p>)}
      </div>
      <div ref={end} />
    </div>
    <div className="flex flex-col gap-3 border-t border-line px-5 py-4">
      <div className="flex flex-wrap gap-1.5">
        {suggestions.map(text => <Button key={text} kind="small" onClick={() => send(text)}>{text}</Button>)}
      </div>
      <form onSubmit={e => { e.preventDefault(); send(draft) }} className="flex items-end gap-2">
        <textarea data-focus rows={2} aria-label="Câu hỏi" placeholder="Nhập câu hỏi" value={draft} onChange={e => setDraft(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft) } }}
          className="min-w-0 flex-1 resize-none rounded border border-control bg-surface px-3 py-2 text-sm outline-offset-1 focus:outline-2 focus:outline-accent" />
        <Button type="submit" kind="primary" aria-label="Gửi" disabled={!draft.trim()} className="size-9 px-0!"><SendHorizontal className="size-4" aria-hidden="true" /></Button>
      </form>
    </div>
  </SidePanel>
}
