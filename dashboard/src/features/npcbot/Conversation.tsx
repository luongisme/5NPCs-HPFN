import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { ArrowDown, ArrowRight } from "lucide-react"
import type { Exchange, Tab, Topic } from "./api"
import { ChoiceTable, RunHistory, WasteTable, type ChatRun } from "./Result"
import { MarkerDrawing } from "./MarkerDrawing"
import { Mascot, type Mood } from "./Mascot"

const tabNames = {
  list: "Danh sách đơn hàng", order: "Đơn hàng", marker: "Giác sơ đồ", compare: "So sánh & duyệt",
  cost: "Chi phí & lợi nhuận", report: "Bàn giao",
}
const examples = [
  "Đơn này lời hay lỗ?",
  "Nên chọn phương án nào?",
  "Giờ tôi nên làm gì tiếp?",
  "Vải 85k một mét thì lãi bao nhiêu?",
]

export type TopicActions = { busy: boolean, onTopic: (topic: Topic) => void }
type Actions = TopicActions & { goTo: (tab: Tab, id?: string, option?: Exchange["option"]) => void }

export function TopicButtons({ items, busy, onTopic, followUp }: TopicActions & { items: Topic[], followUp?: boolean }) {
  return <div className={followUp ? "mt-2 flex flex-wrap items-center gap-2" : "mt-1 grid sm:grid-cols-2 sm:gap-x-4"}>
    {followUp && <span className="text-sm text-(--fg-muted)">Hỏi tiếp:</span>}
    {items.map(item => <button key={item.id} disabled={busy} onClick={() => onTopic(item)}
      className={followUp
        ? "npc-chip max-w-full rounded-full! px-3! py-1! text-left text-[13px]! font-normal!"
        : "justify-start! border-0! px-2! text-left font-normal!"}>{item.name}</button>)}
  </div>
}

// Giữ nguyên chuỗi do máy chủ định dạng, chỉ nhấn mạnh giá trị trong các mẫu của live.
function Fact({ text }: { text: string }) {
  const parts = text.split(/(\d+(?:[.,]\d+)*(?:%| m\b)?|\b[ABC]\b|tự động|đang chờ|đang chạy|đã xong|đã dừng|thất bại)/g)
  return <div>{parts.map((part, i) => i % 2 ? <strong key={i}>{part}</strong> : part)}</div>
}

// Tí Túi đứng cạnh lời của máy. Màn hình hẹp thì ẩn để chữ đủ chỗ.
function Speaker({ mood, children }: { mood: Mood, children: ReactNode }) {
  return <div className="flex min-w-0 items-start gap-3">
    <div className="max-sm:hidden"><Mascot mood={mood} size={40} /></div>
    <div className="min-w-0 flex-1">{children}</div>
  </div>
}

export function Answer({ exchange, busy, onTopic, goTo, latest = true }: Actions & {
  exchange: Exchange, latest?: boolean
}) {
  const { related = [] } = exchange.explanation ?? {}
  const facts = exchange.guidance?.facts ?? exchange.explanation?.facts ?? []
  const tab = exchange.guidance?.tab ?? exchange.choice?.tab ?? exchange.explanation?.tab
  return <div data-answer="" className="min-w-0"><Speaker mood={exchange.choice || exchange.waste ? "happy" : "idle"}>
    <span className="sr-only">NPC-Bot</span>
    <div className="whitespace-pre-wrap">{exchange.bot}</div>
    {facts.length > 0 && <div className="mt-2 text-sm">
      {facts.map(fact => <Fact key={fact} text={fact} />)}
    </div>}
    {exchange.choice && <ChoiceTable choice={exchange.choice} />}
    {exchange.waste && exchange.waste.marker_id !== null && <MarkerDrawing waste={exchange.waste} />}
    {exchange.waste && <WasteTable waste={exchange.waste} />}
    {(facts.length > 0 || exchange.choice || exchange.waste) &&
      <small className="text-xs text-(--fg-muted)">Số liệu do phần mềm tính</small>}
    {latest && related.length > 0 &&
      <TopicButtons followUp items={related.slice(0, 3)} busy={busy} onTopic={onTopic} />}
    {tab && <button className="mt-1 flex! max-w-full text-left whitespace-normal! border-0! bg-transparent! px-0! text-(--primary)! hover:underline"
      disabled={busy} onClick={() => goTo(tab, undefined, exchange.option)}>Mở {tabNames[tab]}<ArrowRight aria-hidden="true" /></button>}
  </Speaker></div>
}

function Turn({ user, children }: { user: string, children: ReactNode }) {
  return <div data-turn="" className="grid min-w-0 gap-3">
    {user && <div className="max-w-[80%] justify-self-end rounded-lg bg-(--primary-soft) px-4 py-2.5 whitespace-pre-wrap">
      <span className="sr-only">Bạn</span>{user}
    </div>}
    {children}
  </div>
}

export function scrollTarget(paused: boolean, previous: string, arrival: string, start: number, bottom: number) {
  return paused || previous === arrival ? null : Math.min(start, bottom)
}

export function pauseFollowing(paused: boolean, previousTop: number, top: number, above: boolean) {
  return above && (paused || top < previousTop)
}

const aboveBottom = (chat: HTMLDivElement) => chat.scrollHeight - chat.clientHeight - chat.scrollTop > 2

type Props = Actions & {
  onDone?: (id: string) => void, onMoney?: (id: string) => void
  history: Exchange[], runs: ChatRun[], pending: string, children?: ReactNode,
  active?: boolean, canSend?: boolean, onExample?: (text: string) => void, off?: boolean
}

export function Conversation({ history, runs, pending, children, active = true, canSend, off, onExample, onDone, onMoney, ...actions }: Props) {
  const log = useRef<HTMLDivElement>(null)
  const last = useRef({ arrival: "", top: 0, height: 0, paused: false })
  const [jump, setJump] = useState(false)
  const empty = !history.length && !pending
  const latest = runs[0]
  const arrival = pending ? "pending-" + history.length : latest?.after === history.length
    ? latest.id : "answer-" + history.length

  // Cuộn đến lời người dùng hoặc thẻ mới. Chỉ thao tác cuộn lên mới tạm dừng theo dõi.
  useLayoutEffect(() => {
    const chat = log.current
    if (!chat || !active) return
    const view = last.current
    if (empty) {
      last.current = { arrival: "", top: 0, height: 0, paused: false }
      setJump(false)
      return
    }
    const target = chat.querySelectorAll<HTMLElement>("[data-turn], [data-run]")
    const start = target[target.length - 1].getBoundingClientRect().top - chat.getBoundingClientRect().top + chat.scrollTop
    const top = scrollTarget(view.paused, view.arrival, arrival, start, chat.scrollHeight - chat.clientHeight)
    if (top !== null) chat.scrollTop = top
    view.top = chat.scrollTop
    view.height = chat.scrollHeight
    view.arrival = arrival
    const observer = new ResizeObserver(() => {
      // Lúc này trình duyệt đã bù vị trí xong. Ghi lại để lần kéo sau so đúng mốc.
      view.top = chat.scrollTop
      view.height = chat.scrollHeight
      view.paused = view.paused && aboveBottom(chat)
      setJump(view.paused)
    })
    observer.observe(chat)
    observer.observe(chat.lastElementChild!)
    return () => observer.disconnect()
  }, [active, arrival, empty])

  function trackScroll(chat: HTMLDivElement) {
    if (empty) return
    const view = last.current
    const above = aboveBottom(chat)
    // Nội dung vừa đổi chiều cao thì trình duyệt tự bù vị trí, không phải người dùng kéo.
    const from = chat.scrollHeight === view.height ? view.top : chat.scrollTop
    view.paused = pauseFollowing(view.paused, from, chat.scrollTop, above)
    view.top = chat.scrollTop
    view.height = chat.scrollHeight
    setJump(view.paused)
  }

  const turns = history.map((exchange, i) => <Turn key={i} user={exchange.user}>
    <Answer exchange={exchange} latest={i === history.length - 1} {...actions} />
  </Turn>)

  return <div className="flex min-h-0 flex-col">
    <div role="log" ref={log} aria-label="Cuộc trò chuyện" tabIndex={0} onScroll={e => trackScroll(e.currentTarget)}
      className="npc-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 text-[15px] leading-relaxed wrap-anywhere">
      {empty && <div className="mx-auto max-w-xl py-4 sm:py-10">
        <div className="mb-4 flex items-center gap-4 sm:gap-6">
          <Mascot mood={off ? "sorry" : "idle"} size={132} title={off ? undefined : "Tí Túi, linh vật của NPC-Bot"} />
          <div>
            <h2 className="text-xl!">Bạn muốn thử điều gì với đơn này?</h2>
            <p className="mt-1 text-(--fg-muted)">{off ? "Tí Túi đang nghỉ. Các phần khác vẫn chạy đủ." : "Để Tí Túi xếp thử, bớt được tí vải nào hay tí đó."}</p>
          </div>
        </div>
        <ul className="divide-y divide-(--border)">
          {examples.map(example => <li key={example}>
            <button className="min-h-12! w-full whitespace-normal! justify-start! border-0! bg-transparent! px-0! text-left font-normal! hover:text-(--primary)! hover:underline"
              disabled={!canSend} onClick={() => onExample?.(example)}>{example}</button>
          </li>)}
        </ul>
      </div>}
      <div className="grid grid-cols-1 gap-3 py-4">
        <div className="grid grid-cols-1 gap-8">
          <RunHistory turns={turns} runs={runs} goTo={actions.goTo} busy={actions.busy} onDone={onDone} onMoney={onMoney} />
          {pending && <Turn user={pending}>
            <div data-answer=""><Speaker mood="thinking"><p><span className="sr-only">NPC-Bot</span>Đang đọc yêu cầu…</p></Speaker></div>
          </Turn>}
        </div>
        {children}
      </div>
    </div>
    {jump && !empty && <button className="npc-chip shrink-0 self-center rounded-full! px-3! py-1! text-[13px]!"
      onClick={() => {
        const chat = log.current!
        chat.scrollTop = chat.scrollHeight
        trackScroll(chat)
      }}><ArrowDown aria-hidden="true" />Xuống cuối</button>}
  </div>
}
