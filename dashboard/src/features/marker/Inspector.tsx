import type { ReactNode } from "react"
import { Lock, LockOpen, Inbox } from "lucide-react"
import { Button, Notice, NumberField, Row, Tabs } from "./ui"
import { cm, num } from "./format"
import { forcedAngle, isValid, problemText, shapeOf, type Problems, type Settings } from "./layout"
import { CutPlans } from "./CutPlans"
import { markerHash, readPlace } from "./place"
import { directions } from "./presets"
import { pieces } from "../../demo/orders"
import { activeMarker, isBusy, changeSettings, isStale, run, selectedRun, setState, useEditor } from "./store"

const tabs = [["piece", "Chi tiết"], ["plans", "Phương án"], ["run", "Tối ưu"]] as const

/** Khung bên phải của chế độ 2D. */
export function Inspector({ problems }: { problems: Problems }) {
  const tab = useEditor(s => s.tab), marker = useEditor(activeMarker)
  return <>
    <Tabs value={tab} tabs={tabs} onChange={next => setState({ tab: next })} />
    {tab === "piece" ? <PieceInfo /> : tab === "plans" ? <CutPlans /> : <><RunFields settings={marker.settings} /><FabricFields settings={marker.settings} /></>}
    <div className="mt-auto flex shrink-0 flex-col gap-2">
      <PreviousSettings />
      <Status problems={problems} />
    </div>
  </>
}

export function PreviousSettings() {
  const marker = useEditor(activeMarker), result = selectedRun(marker)
  if (!result || !isStale(marker, result)) return null
  const { width, direction, minutes, maxSeconds } = result.settings
  const duration = result.kind === "plan" ? ` · ${minutes} phút` : result.kind === "auto" ? ` · ${maxSeconds} giây` : ""
  return <Notice kind="warn" title={`Theo cài đặt cũ: khổ ${cm(width, width % 10 ? 1 : 0)} cm`}>{directions[direction].name}{duration}</Notice>
}

function Status({ problems }: { problems: Problems }) {
  const { items, settings, validation } = useEditor(activeMarker), waiting = items.filter(i => !i.placed).length
  if (validation?.error) return <Notice kind="bad" title="Không kiểm tra được">{validation.error}</Notice>
  const checked = validation?.result
  if (checked?.incomplete_sets.length) return <Notice kind="bad" title="Chưa đủ bộ">
    {checked.incomplete_sets.map(r => <p key={r.set_id}>{`Bộ ${r.set_id} (${r.size}) thiếu ${r.missing.join(", ")}`}</p>)}
  </Notice>
  if (!isValid(problems)) return <Notice kind="bad" title="Sơ đồ chưa hợp lệ">{problemText(problems, settings)}, tô đỏ trên sơ đồ</Notice>
  if (waiting) return <Notice kind="warn" title={`Còn ${waiting} chi tiết chưa đặt`}>Xem ô viền đỏ trong khay</Notice>
  if (validation && !checked) return <p role="status">Đang kiểm tra sơ đồ…</p>
  if (checked && !checked.ok) return <Notice kind="bad" title="Máy chủ từ chối sơ đồ">Kiểm tra vị trí, hướng và giới hạn cắt.</Notice>
  return <Notice kind="good" title="Sơ đồ hợp lệ">Không chồng lấn, không vượt khổ, đủ {items.length} chi tiết</Notice>
}

function PieceInfo() {
  const job = useEditor(isBusy), measuring = useEditor(s => s.tool === "ruler"), { items, settings } = useEditor(activeMarker), selection = useEditor(s => s.selection), nudge = useEditor(s => s.nudge)
  const chosen = items.filter(i => i.placed && selection.has(i.id)), [first] = chosen
  if (!first) return <p className="mt-2 text-muted">{measuring ? "Đang đo. Chọn V để quay lại chỉnh sửa." : job
    ? "Đang giác. Chi tiết sửa được sau khi chạy xong hoặc bấm Dừng."
    : "Bấm vào một chi tiết trên sơ đồ để xem và sửa. Kéo để dời, giữ Shift để chọn thêm."}</p>
  const one = chosen.length === 1, piece = pieces.get(first.piece)!, { box } = shapeOf(pieces, first)
  const locked = chosen.every(i => i.locked)
  const rows: [string, ReactNode][] = [
    ["Canh sợi", "Dọc biên"], ["Hướng", `${first.angle}°`], ["Được xoay", settings.direction === 2 || forcedAngle(pieces, first, settings) != null ? "Không" : "0° và 180°"],
    ["Cách đầu bàn", `${cm(box.left)} cm`], ["Cách biên trên", `${cm(settings.width - box.bottom)} cm`], ["Diện tích", `${num(piece.area / 100)} cm²`],
  ]
  return <>
    <div className="pt-0.5">
      <strong className="text-[15px]">{one ? `${piece.name}, cỡ ${piece.size}` : `${chosen.length} chi tiết`}</strong>
      <div className="text-muted">{locked ? "Đã khóa vị trí" : one && first.group ? "Thuộc một nhóm" : `Đang chọn ${chosen.length} chi tiết`}</div>
    </div>
    {one && <div>{rows.map(([label, value]) => <Row key={label} label={label}>{value}</Row>)}</div>}
    <NumberField label="Bước nhích bằng phím mũi tên" unit="mm" min={1} max={100} value={nudge} onChange={value => setState({ nudge: value })} />
    <div className="grid grid-cols-2 gap-2">
      <Button className="px-1.5" onClick={() => run("lock")}>{locked ? <LockOpen className="size-4" /> : <Lock className="size-4" />}{locked ? "Mở khóa" : "Khóa"}</Button>
      <Button className="px-1.5" onClick={() => run("tray")}><Inbox className="size-4" />Về khay</Button>
    </div>
  </>
}

/** Khổ và chiều vải thuộc về mã hàng nên chỉ sửa ở bước Đơn, rập, vải; ở đây chỉ nhắc lại. */
function FabricFields({ settings }: { settings: Settings }) {
  const id = useEditor(s => s.id), { whole } = readPlace(location.hash)
  return <>
    <div>
      <Row label="Khổ vải">{cm(settings.width, settings.width % 10 ? 1 : 0)} cm</Row>
      <Row label="Chiều vải">{directions[settings.direction].name}</Row>
    </div>
    <a href={markerHash(id, { whole, step: "order" })} className="font-semibold text-accent hover:underline">Sửa khổ vải, chiều vải</a>
  </>
}

function RunFields({ settings }: { settings: Settings }) {
  return <>
    <div className="grid grid-cols-2 gap-2">
      <NumberField label="Thời gian tối đa" unit="giây" min={5} max={300} value={settings.maxSeconds} onChange={n => changeSettings({ maxSeconds: Math.round(n) })} />
    </div>
  </>
}
