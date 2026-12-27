import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { ChevronDown, CircleHelp, Send, Upload, X } from "lucide-react"
import {
  acceptReply, ask, chatTurn, editQuestion, followUpSettings, health, moneyQuestion, pendingAfterReply, modeNames, plans, planWarnings, poll, orderPlan,
  createDraft, run, runTarget, selectable, variant, type ChatChoice, type ChatTarget, type OrderPreview, type Uploaded,
  selectionSource, topicAnswer, topics, upload, type CatalogTopic, type Topic,
  type Draft, type Exchange, type Plan, type Question, type Selection, type SelectionSnapshot, type Tab, type Trial,
} from "./api"
import { approvedPlan, choosePlan, chosenPlan } from "../marker/chosen"
import { costKey, getState } from "../marker/store"
import { readyOrder } from "../marker/server"
import Preview from "./Preview"
import OrderChange from "./OrderChange"
import { Conversation, TopicButtons, type TopicActions } from "./Conversation"
import type { ChatRun } from "./Result"

const states = { queued: "Đang chờ", running: "Đang chạy", done: "Đã xong", failed: "Thất bại", stopped: "Đã dừng" }
export const reasons = {
  no_key: "Chưa cấu hình khóa API.", budget: "Đã hết hạn mức.", model: "Model AI này chưa có giá nên chưa bật.",
}
const planLabel = (plan: Plan) => [plan.order_name || "Đơn không tên", plan.name, modeNames[plan.mode], states[plan.state]].join(" · ")
type Props = { active: boolean, goTo: (tab: Tab, id?: string) => void, choice?: ChatChoice }

export function planActions(busy: boolean, plan: Plan | undefined, error: string, chatReady: boolean) {
  const canRun = !busy && !(plan && error)
  return { canRun, canSend: canRun && chatReady }
}

export function PlanError({ error, busy, retry }: { error: string, busy: boolean, retry: () => void }) {
  return <div className="flex flex-wrap items-center gap-2">
    <p role="alert" className="wrap-anywhere">{error}</p>
    <button className="npc-chip px-2! py-1!" disabled={busy} onClick={retry}>Thử lại</button>
  </div>
}

// Ví dụ cỡ chưa có rập thật, engine phải ước tính. Người dùng cần thấy trước khi cắt.
export function OrderWarnings({ list }: { list: string[] }) {
  if (!list.length) return null
  return <ul role="status" aria-label="Cảnh báo của đơn"
    className="npc-scroll mt-2 max-h-20 overflow-y-auto rounded-md bg-(--accent-soft) px-2 py-1 text-xs text-(--accent)">
    {list.map(text => <li key={text}>{text}</li>)}
  </ul>
}

export function AiNotice({ list, busy, onTopic }: TopicActions & { list: CatalogTopic[] }) {
  const privacy = list.find(item => item.id === "privacy")
  return <p className="mt-1.5 text-xs leading-relaxed wrap-anywhere text-(--fg-muted)">
    NPC-Bot dùng AI của OpenAI để hiểu câu hỏi và diễn đạt câu trả lời, có thể hiểu sai. Mọi con số do phần mềm tính.{" "}
    {privacy && <button type="button" disabled={busy} onClick={() => onTopic(privacy)}
      className="min-h-6! max-w-full border-0! bg-transparent! p-0! text-xs! font-normal! text-(--primary)! underline underline-offset-2">
      Dữ liệu gửi cho AI
    </button>}
  </p>
}

export function TopicMenu({ list, reason, busy, onTopic, children }: TopicActions & {
  list: CatalogTopic[], reason: string | null, children?: ReactNode
}) {
  const menu = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  function choose(topic: Topic) {
    menu.current?.close()
    onTopic(topic)
  }
  return <>
    <div className="flex items-center gap-2">
      {children}
      <button ref={trigger} className="shrink-0 max-sm:w-11 max-sm:px-0!" aria-label="Hỏi đáp"
        aria-haspopup="dialog" disabled={!list.length} aria-disabled={busy || undefined}
        onClick={() => { if (!busy) menu.current?.showModal() }}>
        <CircleHelp aria-hidden="true" /><span className="hidden sm:inline">Hỏi đáp</span>
      </button>
    </div>
    {list.length > 0 && <dialog ref={menu} aria-labelledby="npc-topics" onClose={() => trigger.current?.focus()}
      onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close() }}
      className="m-auto w-[min(42rem,92vw)] overflow-hidden rounded-lg border border-(--border) bg-(--surface) text-(--fg) backdrop:bg-black/40">
      <div className="npc-scroll max-h-[85dvh] overflow-y-auto px-4 pb-4 sm:px-6">
        <div className="sticky top-0 flex items-center justify-between gap-3 border-b border-(--border) bg-(--surface) py-2">
          <h2 id="npc-topics">Hỏi về phần mềm</h2>
          <button aria-label="Đóng" className="w-11 px-0!" onClick={() => menu.current?.close()}>
            <X aria-hidden="true" />
          </button>
        </div>
        {Object.entries(Object.groupBy(list, t => t.group)).map(([group, items]) =>
          <div key={group} className="mt-4">
            <h3 className="font-semibold text-(--primary)">{group}</h3>
            <TopicButtons items={items!} busy={busy} onTopic={choose} />
          </div>)}
      </div>
    </dialog>}
    {reason && <p role="alert">NPC-Bot chưa sẵn sàng. {reason}
      {list.length > 0 && " Phần hỏi đáp có sẵn vẫn dùng được."}</p>}
  </>
}

// Bàn phím ảo có thể thu hẹp vùng nhìn mà không đổi chiều cao dvh.
function useChatViewport(active: boolean) {
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const root = document.getElementById("root")
    if (!active || !viewport || !root) return
    const update = () => {
      root.style.setProperty("--visible-height", viewport.height + "px")
      root.style.setProperty("--visible-top", viewport.offsetTop + "px")
    }
    update()
    viewport.addEventListener("resize", update)
    viewport.addEventListener("scroll", update)
    return () => {
      viewport.removeEventListener("resize", update)
      viewport.removeEventListener("scroll", update)
      root.style.removeProperty("--visible-height")
      root.style.removeProperty("--visible-top")
    }
  }, [active])
}

function useHealth(active: boolean) {
  const [reason, setReason] = useState<string | null>(null)
  useEffect(() => {
    if (!active) return
    setReason(null)
    return poll(15000, health, value => {
      setReason(value.ready ? "" : value.reason ? reasons[value.reason] : "Máy chủ chưa sẵn sàng.")
      return false
    }, error => setReason(error.message))
  }, [active])
  return reason
}

function planOwner(plan: Plan) {
  const { code, work } = getState()
  return work[code]?.planId === plan.plan_id ? code : plan.order_name
}

// Trial cards can point to a plan created after the last list refresh.
export async function openBotPage(goTo: Props["goTo"], tab: Tab, plan?: Plan, option?: Plan["option"],
  id = plan?.plan_id, signal?: AbortSignal) {
  if (id && (tab === "compare" || tab === "cost" || tab === "report")) {
    if (id !== plan?.plan_id) {
      const list = await plans(AbortSignal.timeout(10000))
      if (signal?.aborted) return
      plan = list.find(row => row.plan_id === id)
      if (!plan) throw new Error("Không tìm thấy kế hoạch của lượt thử.")
    }
    const code = planOwner(plan)
    const key = option ?? plan.best
    if (code && key) choosePlan(code, { planId: id, option: key })
  }
  goTo(tab, id)
}

export function contextFor(plan?: Plan) {
  if (!plan) return
  const owner = planOwner(plan)
  const { prices } = getState()
  const approved = owner && approvedPlan(owner)
  return {
    option: plan.option ?? (approved && approved.planId === plan.plan_id ? approved.option : undefined),
    fabric_price: owner && prices[costKey(owner)] || undefined,
    approved: approved && approved.planId === plan.plan_id && (!plan.option || plan.option === approved.option) || undefined,
  }
}

// History already has a fresh list for a plan click. Only an automatic refresh keeps the conversation.
export async function botSource(signal: AbortSignal, target: ChatTarget | undefined,
  current: () => { selected?: Selection, inConversation: boolean }
): Promise<{ list: Plan[], selection: Selection, warnings?: string[] }> {
  if (target && "plan" in target) return { list: target.list, selection: target.plan }
  const list = await plans(AbortSignal.any([signal, AbortSignal.timeout(10000)]))
  const state = getState(), code = target?.code ?? state.code
  const previous = target ? undefined : current(), kept = previous?.inConversation ? previous.selected : undefined
  const owner = kept && "plan_id" in kept && planOwner(kept)
  const next = orderPlan(target ? list.filter(selectable) : list, code, chosenPlan(owner || code), approvedPlan(code),
    state.work[code]?.planId, previous?.selected, previous?.inConversation)
  if (next) return { list, selection: next }
  const { order_id, width, order, warnings } = await readyOrder(code)
  return { list, selection: { order_id, name: code, data: { width, order } }, warnings }
}

export default function NpcBot({ active, goTo, choice }: Props) {
  useChatViewport(active)
  const reason = useHealth(active)
  const [catalog, setCatalog] = useState<CatalogTopic[]>([])
  const [options, setOptions] = useState<Plan[]>([])
  const [selected, setSelected] = useState<Selection>()
  const selection = useRef<SelectionSnapshot>({ selection: undefined, revision: 0 })
  const handled = useRef(0)
  const [uploading, setUploading] = useState(false)
  const [orderPreview, setOrderPreview] = useState<OrderPreview | null>(null)
  const [orderError, setOrderError] = useState("")
  const creating = useRef(false)
  const [loading, setLoading] = useState(false)
  const [planError, setPlanError] = useState("")
  const [retry, setRetry] = useState(0)
  const [sourceError, setSourceError] = useState("")
  const [history, setHistory] = useState<Exchange[]>([])
  const [question, setQuestion] = useState<Question>({ text: "" })
  const { text } = question
  const [pending, setPending] = useState("")
  const asking = !!pending
  const [askError, setAskError] = useState("")
  const [destination, setDestination] = useState<{ tab: Tab, option?: Plan["option"] } | null>(null)
  const navigation = useRef<AbortController | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [previewKey, setPreviewKey] = useState("")
  const [starting, setStarting] = useState(false)
  const [runError, setRunError] = useState("")
  const [runs, setRuns] = useState<ChatRun[]>([])
  const [warnings, setWarnings] = useState<string[]>([])
  const [pendingRunId, setPendingRunId] = useState<string>()
  const linkedQuestion = pendingRunId ? { ...question, runId: pendingRunId } : question
  const input = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  // Read the latest conversation at refresh time without restarting the
  // plan request on each turn, edit or completed trial.
  const inConversation = useRef(false)
  useLayoutEffect(() => {
    inConversation.current = !!(history.length || pending || draft || orderPreview || runs.length || text.trim())
  }, [history, pending, draft, orderPreview, runs, text])

  const plan = selected && "plan_id" in selected ? selected : undefined
  const order = selected && !("plan_id" in selected) ? selected : undefined
  const source = selectionSource(selected)
  const sourceMode = plan?.mode ?? "set"
  const base = followUpSettings(draft, sourceMode)
  const busy = asking || starting || loading || uploading || !!destination
  const { canRun, canSend } = planActions(busy, plan, planError, reason === "" && (!draft || !!base))

  const finishRun = useCallback((id: string) => {
    setRuns(list => list.map(r => r.id === id ? { ...r, done: true } : r))
  }, [])

  function priceRun(id: string) {
    setPendingRunId(undefined)
    setQuestion(moneyQuestion(id))
    input.current?.focus({ preventScroll: true })
  }

  function changeDraft(value: Draft | null) {
    setDraft(value)
    setRunError("")
  }

  function selectSource(next: Selection | undefined, refresh = false) {
    const snapshot = { selection: next, revision: selection.current.revision }
    // A new option on the same plan keeps the conversation and its trial cards.
    const keep = refresh && acceptReply(selection.current, snapshot)
    if (!keep) snapshot.revision++
    if (!keep) navigation.current?.abort()
    selection.current = snapshot
    setSelected(next)
    if (keep) return
    setWarnings([])
    setPending("")
    setStarting(false)
    setUploading(false)
    creating.current = false
    setOrderPreview(null)
    setOrderError("")
    setDestination(null)
    setSourceError("")
    setHistory([])
    setAskError("")
    changeDraft(null)
    setRuns([])
    setPendingRunId(undefined)
    setQuestion(q => ({ text: q.text }))
  }

  useEffect(() => {
    if (!active) return
    return poll(15000, topics, list => {
      setCatalog(list)
      return true
    }, error => {
      setCatalog([])
      return error.status === 404
    })
  }, [active])

  useLayoutEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const { signal } = controller
    const pendingChoice = choice && choice.counter !== handled.current ? choice : undefined
    if (pendingChoice) selectSource(undefined)
    setLoading(true)
    setSourceError("")
    botSource(signal, pendingChoice?.target, () => ({
      selected: selection.current.selection, inConversation: inConversation.current,
    })).then(({ list, selection: next, warnings }) => {
      if (signal.aborted) return
      if (pendingChoice) handled.current = pendingChoice.counter
      setOptions(list)
      selectSource(next, true)
      if (warnings) setWarnings(warnings)
      setPlanError("")
    }).catch(error => {
      if (!signal.aborted) setPlanError(error.message)
    }).finally(() => {
      if (!signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [active, retry, choice])

  useEffect(() => {
    if (!active || !plan?.plan_id) return
    const controller = new AbortController()
    const { signal } = controller
    planWarnings(plan.plan_id, AbortSignal.any([signal, AbortSignal.timeout(15000)]))
      .catch(() => ["Chưa đọc được cảnh báo của đơn này."])
      .then(list => { if (!signal.aborted) setWarnings(list) })
    return () => controller.abort()
  }, [active, plan?.plan_id])

  useLayoutEffect(() => {
    const field = input.current
    if (!field || !active) return
    const resize = () => {
      field.style.height = "auto"
      field.style.height = field.scrollHeight + "px"
    }
    resize()
    window.addEventListener("resize", resize)
    return () => window.removeEventListener("resize", resize)
  }, [text, active])

  useEffect(() => () => navigation.current?.abort(), [active])

  const openPage = useCallback((tab: Tab, id?: string, option?: Plan["option"]) => {
    navigation.current?.abort()
    const controller = new AbortController()
    navigation.current = controller
    void openBotPage(goTo, tab, plan, option, id, controller.signal).catch(error => {
      if (!controller.signal.aborted) setSourceError(error.message)
    })
  }, [goTo, plan])

  useEffect(() => {
    if (!destination) return
    if (!active) {
      setDestination(null)
      return
    }
    const timer = setTimeout(() => {
      setDestination(null)
      openPage(destination.tab, undefined, destination.option)
    }, 1200)
    return () => clearTimeout(timer)
  }, [destination, active, openPage])

  function selectOrder({ order_id, width, order, warnings = [] }: Uploaded, name: string) {
    selectSource({ order_id, name, data: { width, order }, uploaded: true })
    setWarnings(warnings)
  }

  async function chooseFile(file: File) {
    const sent = selection.current
    setUploading(true)
    setSourceError("")
    try {
      const uploaded = await upload(file)
      if (acceptReply(sent, selection.current)) selectOrder(uploaded, file.name)
    } catch (error) {
      if (acceptReply(sent, selection.current)) setSourceError((error as Error).message)
    } finally {
      if (acceptReply(sent, selection.current)) setUploading(false)
    }
  }

  async function createOrder() {
    if (!canRun || !orderPreview || creating.current) return
    const sent = selection.current
    creating.current = true
    setUploading(true)
    setOrderError("")
    try {
      const uploaded = await variant(orderPreview.change)
      if (!acceptReply(sent, selection.current)) return
      const suffix = ", đã đổi"
      const name = order?.name || plan?.order_name || plan?.name || "Đơn không tên"
      const settings = base ?? { mode: sourceMode,
        limits: plan?.limits ?? { table_len: null, max_sets: null, max_plies: null } }
      const one_way = history.findLast(p => p.one_way !== undefined)?.one_way
      const ready = createDraft({ intent: "set", current: settings, base: settings, scenarios: [], notes: [], one_way })
      selectOrder(uploaded, [...name.trim()].slice(0, 120 - suffix.length).join("") + suffix)
      setHistory([{ user: "", bot: "Đã tạo đơn mới. Bấm Chạy thử để phần mềm tính.", one_way }])
      setPreviewKey(ready.request_id)
      changeDraft(ready)
    } catch (error) {
      if (acceptReply(sent, selection.current)) setOrderError((error as Error).message)
    } finally {
      if (acceptReply(sent, selection.current)) {
        creating.current = false
        setUploading(false)
      }
    }
  }

  function openTopic(topic: Topic) {
    void send(topic.name, topic.id)
  }

  async function send(user: string, topicId?: string) {
    if (busy || (!topicId && (!canSend || !user.trim()))) return
    const sent = selection.current
    const target = runTarget(runs, linkedQuestion)
    if (!topicId) {
      input.current?.focus({ preventScroll: true })
      setQuestion({ text: "" })
    }
    setPending(user)
    setAskError("")
    try {
      const reply = topicId ? await topicAnswer(topicId, source.plan_id) :
        await ask(source, user, base, history, target?.id, linkedQuestion.runId && target ? true : undefined, order?.data, contextFor(plan))
      if (!acceptReply(sent, selection.current)) return
      const next = pendingAfterReply(linkedQuestion, orderPreview, reply)
      if (!topicId) setPendingRunId(next.runId)
      setOrderPreview(next.preview)
      if (reply.intent === "order") setOrderError("")
      const turn = chatTurn(user, reply, draft, target?.number)
      setHistory([...history, turn.exchange])
      if (turn.destination) setDestination({ tab: turn.destination, option: turn.exchange.option })
      if (turn.proposal && turn.draft) {
        setPreviewKey(turn.draft.request_id)
        changeDraft(turn.draft)
      } else if (turn.draft !== draft) setDraft(turn.draft)
    } catch (error) {
      if (acceptReply(sent, selection.current)) {
        if (!topicId) setQuestion(editQuestion(question, user))
        setAskError((error as Error).message)
      }
    } finally {
      if (acceptReply(sent, selection.current)) setPending("")
    }
  }

  async function start(trial: Trial) {
    if (!canRun || !draft || draft.sent) return
    const sent = selection.current
    setStarting(true)
    setRunError("")
    try {
      const { run_id } = await run(source, trial, order?.name)
      if (!acceptReply(sent, selection.current)) return
      setDraft({ ...draft, sent: true })
      setRuns(previous => [{ id: run_id, minutes: trial.minutes, base: trial.base, goal: trial.goal, after: history.length }, ...previous])
    } catch (error) {
      if (acceptReply(sent, selection.current)) setRunError((error as Error).message)
    } finally {
      if (acceptReply(sent, selection.current)) setStarting(false)
    }
  }

  const placeholder = order ? order.name : loading ? "Đang tải…" : "Chưa có kế hoạch nào đã xong"
  const selectedLabel = plan ? planLabel(plan) : placeholder
  return <div className="npc-chat mx-auto grid w-full max-w-[820px] grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] content-end"
    data-active={active || undefined}>
    <div className="border-b border-(--border) py-2 sm:py-3">
      <TopicMenu list={catalog} reason={reason} busy={busy} onTopic={openTopic}>
        <label className="relative min-w-0 flex-1 rounded-md border border-(--border-strong) bg-(--surface) focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-(--ring)">
          <select aria-label="Kế hoạch đã có" title={selectedLabel} className="absolute inset-0 w-full mt-0! h-full! cursor-pointer opacity-0"
            value={plan?.plan_id ?? ""} disabled={busy || !!planError || !options.length}
            onChange={e => {
              selectSource(options.find(p => p.plan_id === e.target.value))
            }}>
            {!plan && <option value="" disabled>{placeholder}</option>}
            {options.map(p => <option key={p.plan_id} value={p.plan_id} disabled={!selectable(p)}>
              {planLabel(p)}
            </option>)}
          </select>
          <span aria-hidden="true" className="pointer-events-none flex min-h-[42px] items-center justify-between gap-1 px-2 py-1 text-sm font-normal">
            <span className="min-w-0 truncate">{selectedLabel}</span><ChevronDown />
          </span>
        </label>
        <button aria-label="Tải đơn" className="shrink-0 max-sm:w-11 max-sm:px-0!" disabled={busy}
          onClick={() => fileInput.current?.click()}>
          <Upload aria-hidden="true" /><span className="hidden sm:inline">Tải đơn</span>
        </button>
        <input hidden ref={fileInput} type="file" accept=".json,application/json" disabled={busy}
          onChange={e => {
            const file = e.target.files?.[0]
            e.target.value = ""
            if (file) void chooseFile(file)
          }} />
      </TopicMenu>
      {reason === null && <p className="hint">Đang kiểm tra kết nối…</p>}
      {sourceError && <p role="alert">{sourceError}</p>}
      {planError && <PlanError error={planError} busy={busy} retry={() => setRetry(n => n + 1)} />}
      <OrderWarnings list={warnings} />
    </div>
    <Conversation active={active} history={history} pending={pending} runs={runs} busy={busy}
      onDone={finishRun} onMoney={priceRun} goTo={openPage} onTopic={openTopic} canSend={canSend} off={!!reason} onExample={send}>
      {orderPreview ? <OrderChange preview={orderPreview} busy={!canRun} error={orderError}
        onDismiss={() => setOrderPreview(null)} onCreate={createOrder} /> :
        draft && <Preview key={previewKey} draft={draft} sourceMode={sourceMode} busy={!canRun} error={runError}
        onChange={changeDraft} onRun={start} />}
    </Conversation>
    <div className="py-2 sm:py-3">
      {linkedQuestion.runId && <button className="npc-chip mb-1" disabled={busy}
        onClick={() => { setPendingRunId(undefined); setQuestion({ text }) }}>Bỏ liên kết với lượt thử <X aria-hidden="true" /></button>}
      {askError && <p role="alert" className="mb-2">{askError}</p>}
      {draft && !base && <p role="alert" className="mb-2">Kiểm tra lại thiết lập chung trước khi gửi.</p>}
      <div className="flex items-end gap-1 rounded-lg border border-(--border-strong) bg-(--surface) p-1 focus-within:border-(--ring) focus-within:ring-1 focus-within:ring-(--ring)">
        <label className="flex-1">
          <span className="sr-only">Yêu cầu của bạn</span>
          <textarea className="block max-h-[calc(5lh+1.25rem)] min-h-11 w-full resize-none overflow-y-auto px-2 py-2.5 text-base leading-6 font-normal outline-none! placeholder:text-(--fg-muted)"
            ref={input} value={text} rows={1} maxLength={500} placeholder="Ví dụ, bàn cắt dài 5 mét"
            disabled={reason !== ""} readOnly={asking} onChange={e => {
              if (!e.target.value.trim()) setPendingRunId(undefined)
              setQuestion(editQuestion(question, e.target.value))
            }}
            onKeyDown={e => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return
              e.preventDefault()
              void send(text)
            }} />
        </label>
        <button className="primary w-11 shrink-0 px-0!" aria-label="Gửi"
          disabled={!canSend || !text.trim()} onClick={() => send(text)}>
          <Send aria-hidden="true" />
        </button>
      </div>
      <AiNotice list={catalog} busy={busy} onTopic={openTopic} />
    </div>
  </div>
}
