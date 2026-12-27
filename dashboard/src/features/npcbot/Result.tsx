import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { num } from "../../lib/format"
import { disconnected, goalLine, missingRun, pollProgress, progressClock, type Choice, type Goal, type Progress, type SubmittedRun, type Tab, type Waste } from "./api"
import { submittedSettings } from "./Preview"

type Item = Progress["items"][number]
type RunningItem = Pick<Item, "id" | "label" | "state" | "queue_place" | "error"> & { seconds: number, percent: number }
const columns = ["Tổng lượng vải (m)", "Chênh lệch (m)", "Hiệu suất", "Sơ đồ", "Bàn trải"]

function status(item: RunningItem) {
  if (item.state === "waiting") return "Chờ tới lượt"
  if (item.state === "skipped") return "Không cần chạy"
  if (item.state === "queued") return "Đang chờ, vị trí " + num(item.queue_place)
  if (item.state === "running") return num(item.seconds) + " giây"
  const state = { done: "Đã xong", stopped: "Đã dừng", failed: "Thất bại" }[item.state]
  return item.error ? state + " · " + item.error : state
}

export function RunningItems({ items, goal }: { items: RunningItem[], goal?: Goal }) {
  // Các lượt có cùng thời lượng, kể cả lượt gốc. Lượt đang chờ đóng góp 0%.
  const progress = (item: RunningItem) => goal
    ? (["done", "failed", "stopped", "skipped"].includes(item.state) ? 100 : 0) : item.percent
  const total = items.length ? Math.round(items.reduce((sum, item) => sum + progress(item), 0) / items.length) : 0
  return <>
    <ul className="mt-3 grid gap-2">
      {items.map(item => <li key={item.id}>
        <div className="flex flex-wrap justify-between gap-x-3">
          <strong>{item.state === "running" ? "Đang chạy: " + item.label : item.label}</strong>
          <span className="text-(--fg-muted)">{status(item)}</span>
        </div>
      </li>)}
    </ul>
    <div className="mt-3 flex items-center gap-3">
      <div role="progressbar" aria-label="Tổng tiến độ" aria-valuenow={total}
        className="h-1.5 flex-1 overflow-hidden rounded bg-(--border)">
        <div className="h-full bg-(--primary)" style={{ width: total + "%" }} />
      </div>
      <span className="numeric">{num(total)}%</span>
    </div>
  </>
}

const noResult = (item: Item) => "chưa có kết quả" + (item.error ? " · " + item.error : "")

function measurements(item: Item) {
  const { total_m, delta_m, efficiency, markers, spreads, verdict } = item
  const delta = delta_m == null ? "" : (delta_m > 0 ? "+" : "") + num(delta_m, 2)
  return [
    total_m == null ? noResult(item) : <span className="numeric">{num(total_m, 2)}</span>,
    item.id === "base" ? "mốc so sánh" : verdict === "unclear" ? "chưa rõ" : <span className="numeric">{delta}</span>,
    efficiency == null ? "" : <span className="numeric">{num(efficiency, 2)}%</span>,
    markers == null ? "" : <span className="numeric">{num(markers)}</span>,
    spreads == null ? "" : <span className="numeric">{num(spreads)}</span>,
  ]
}

function Comparison({ result }: { result: Progress }) {
  const comparing = result.items.length > 1
  const visible = columns.map((name, i) => ({ name, i })).filter(({ i }) => comparing || i !== 1)
  const rows = result.items.filter(item => item.state !== "skipped").map(item => {
    const values = measurements(item)
    return {
      id: item.id, label: item.label, values: visible.map(({ i }) => values[i]),
      error: item.verdict === "none" && item.id !== "base" ? noResult(item) : undefined,
    }
  })
  return <ResultTable caption={comparing ? "So sánh lượng vải với “Giữ nguyên thiết lập”" : "Kết quả"}
    rows={rows} headers={visible.map(c => c.name)}
    winner={result.goal ? result.reached_id ?? null : comparing ? result.best : null}
    badge={result.goal ? "Đạt mục tiêu" : "Tốt nhất"} />
}

export function ChoiceTable({ choice }: { choice: Choice }) {
  const headers = ["Tổng lượng vải (m)", "Sơ đồ", "Bàn trải"]
  if (choice.price !== null) headers.push("Tiền vải (đ)")
  const rows = choice.rows.map(row => ({
    id: row.key,
    label: choice.tab && row.key !== row.label ? row.key + " · " + row.label : row.label,
    values: [row.total_m, row.markers, row.spreads, row.amount].map((value, i) =>
      value === null ? "—" : <span className="numeric">{num(value, i === 0 ? 2 : 0)}</span>),
  }))
  return <>
    <h3 className="mt-3 font-semibold">{choice.title}</h3>
    <ResultTable caption={choice.title} rows={rows} headers={headers} winner={choice.best}
      badge={choice.tab ? "Nên chọn" : "Tốt nhất"} />
  </>
}

export function WasteTable({ waste }: { waste: Waste }) {
  const rows = waste.rows.map(row => ({
    id: row.marker_id,
    label: <>Sơ đồ {num(row.marker_id)}<span className="block font-normal text-(--fg-muted)">{row.sets}</span></>,
    values: [row.length_m, row.plies, row.efficiency, row.waste_m].map((value, i) =>
      <span className="numeric">{num(value, i === 1 ? 0 : 2)}</span>),
  }))
  return <>
    <h3 className="mt-3 font-semibold">{waste.title}</h3>
    <ResultTable caption={waste.title} rows={rows} headers={["Dài (m)", "Số lớp", "Hiệu suất (%)", "Vải thừa (m)"]}
      first="Sơ đồ" winner={waste.marker_id} badge="Thừa nhiều nhất" warning />
  </>
}

function ResultTable({ caption, rows, headers, winner, badge, first = "Phương án", warning }: {
  caption: string, headers: string[], winner: string | number | null, badge: string, first?: string, warning?: boolean
  rows: { id: string | number, label: ReactNode, values: ReactNode[], error?: string }[]
}) {
  return <div className="mt-4 @container">
    <table className="w-full table-fixed whitespace-normal! [&_th]:p-2! [&_td]:p-2! @max-xl:block @max-xl:[&_tbody]:block @max-xl:[&_td]:py-1!">
      <caption className="sr-only">{caption}</caption>
      <thead className="@max-xl:sr-only">
        <tr><th scope="col" className="w-1/4">{first}</th>
          {headers.map(name => <th scope="col" key={name}>{name}</th>)}
        </tr>
      </thead>
      <tbody>{rows.map(({ id, label, values, error }) => {
        const best = id === winner
        const tint = warning ? " bg-(--accent-soft)!" : " bg-(--success-soft)!"
        return <tr key={id} className={"@max-xl:block" + (best ? tint : "")}>
          <th scope="row" className="@max-xl:block @max-xl:font-semibold!">
            {label}
            {best && <strong className={warning ? "block text-(--accent)" : "block text-(--success)"}>{badge}</strong>}
          </th>
          {error
            ? <td colSpan={headers.length} className="text-left @max-xl:block">
              {error}
            </td>
            : headers.map((name, i) => <td key={name}
              className={"@max-xl:flex @max-xl:justify-between @max-xl:gap-2 " + (warning
                ? "@max-xl:last:font-semibold!" : "@max-xl:[&:nth-child(-n+3)]:font-semibold!")}>
              <span aria-hidden="true" className="text-left @xl:hidden">{name}</span>
              {values[i]}
            </td>)}
        </tr>
      })}</tbody>
    </table>
  </div>
}

type Navigation = { goTo: (tab: Tab, id?: string) => void }

type RunActions = {
  onDone?: (id: string) => void, onMoney?: (id: string) => void, busy?: boolean
}

export function Completed({ result, goTo, onMoney, busy }: Navigation & {
  result: Progress, onMoney?: () => void, busy?: boolean
}) {
  const winner = result.items.find(item => item.id === result.best)
  const planId = winner && (winner.state === "done" || winner.state === "stopped") && Number.isFinite(winner.total_m)
    && winner.plan_id && /^[a-f0-9]{16}$/i.test(winner.plan_id) ? winner.plan_id : null
  const conclusion = result.conclusion ?? ""
  // Số dùng dấu phẩy thập phân, nên dấu chấm kèm khoảng trắng là hết câu đầu.
  const lead = conclusion.split(/(?<=\.)\s/, 1)[0]
  const skipped = result.items.filter(item => item.state === "skipped")
  return <>
    <h3 className="sr-only">Kết luận</h3>
    <div className="mt-3 whitespace-pre-line">
      <strong className="text-base">{lead}</strong>{conclusion.slice(lead.length)}
    </div>
    <p className="hint">Kết luận do phần mềm viết từ số liệu đã tính, không phải AI viết.</p>
    <Comparison result={result} />
    {skipped.length > 0 && <p className="hint mt-2">Không cần chạy: {skipped.map(item => item.label).join("; ")}.</p>}
    {planId && <div className="mt-4 flex flex-wrap gap-2">
      <button onClick={() => goTo("compare", planId)}>Xem phương án</button>
      <button onClick={() => goTo("marker", planId)}>Xem sơ đồ</button>
      <button disabled={busy} onClick={onMoney}
        className="border-0! bg-transparent! text-(--primary)! font-normal! hover:underline">Tính ra tiền</button>
    </div>}
  </>
}

export function runSummary(result: Progress) {
  if (result.state === "running") return "Đang chạy"
  const best = result.items.find(item => item.id === result.best)
  const single = result.items.length === 1
  if (best?.total_m == null) return single ? "chưa có kết quả" : "chưa có kết quả so sánh"
  const label = single ? best.label : best.id === "base" ? "Giữ nguyên" : best.id
  return label + " · " + num(best.total_m, 2) + " m"
}

function Result({ id, minutes, base, goal, goTo, newest, number, onDone, onMoney, busy }: Navigation & RunActions & SubmittedRun & {
  newest: string, number: number
}) {
  const [result, setResult] = useState<(Progress & { items: (Item & RunningItem)[] }) | null>(null)
  const [error, setError] = useState("")
  const [retry, setRetry] = useState(0)
  const [clock] = useState(() => progressClock(minutes))
  const card = useRef<HTMLDetailsElement>(null)

  useLayoutEffect(() => {
    if (card.current) card.current.open = id === newest
  }, [id, newest])

  useEffect(() => {
    return pollProgress(id, value => {
      const now = performance.now()
      const items = value.items.map(item => ({ ...item, ...clock(item, now) }))
      setError("")
      if (value.state === "done") onDone?.(id)
      setResult({ ...value, items })
    }, setError)
  }, [id, clock, onDone, retry])

  return <details ref={card} open={id === newest} data-run={id}
    className="group min-w-0 rounded-lg border border-(--border) bg-(--surface) p-3 sm:p-5">
    <summary className={"cursor-pointer py-1 font-semibold" + (goal ? "" : " truncate")}>
      Lượt {num(number)}{goal && " · " + goalLine(goal)}
      <span className="ml-2 font-normal text-(--fg-muted) group-open:hidden">
        {error === missingRun ? "Không còn trên máy chủ" : error || (result ? runSummary(result) : "Đang lấy tiến độ…")}
      </span>
    </summary>
    <p className="text-sm">{result?.items.length === 1 ? "" : "So với: "}{submittedSettings(base)}</p>
    {error && <p role="alert">{error}</p>}
    {error === disconnected && <button onClick={() => {
      setError("")
      setRetry(n => n + 1)
    }}>Nối lại</button>}
    {result && error !== missingRun && <>
      {result.state === "running" && <RunningItems goal={goal} items={result.items} />}
      {result.state === "done" && <Completed result={result} goTo={goTo} busy={busy} onMoney={() => onMoney?.(id)} />}
    </>}
  </details>
}

export type ChatRun = SubmittedRun & { after: number, done?: boolean }

export function RunHistory({ runs, turns, goTo, ...actions }: Navigation & RunActions & {
  runs: ChatRun[], turns: ReactNode[]
}) {
  // Chèn từ cuối về đầu để chỉ số lượt hỏi không đổi. Khóa theo run_id giữ nguyên vòng lấy tiến độ.
  const entries = [...turns]
  runs.forEach((run, index) => {
    entries.splice(run.after, 0,
      <Result key={run.id} {...run} {...actions} newest={runs[0].id} number={runs.length - index} goTo={goTo} />)
  })
  return entries
}
