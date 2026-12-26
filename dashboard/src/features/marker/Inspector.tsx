import type { ReactNode } from "react"
import { Lock, LockOpen, Inbox } from "lucide-react"
import { Button, Choices, Notice, NumberField, Row, Tabs } from "./ui"
import { cm, num } from "./format"
import { isValid, shapeOf, type Problems, type Settings } from "./layout"
import { markerHash, readPlace } from "./place"
import { directions } from "./presets"
import { pieces } from "../../demo/orders"
import { activeMarker, changeSettings, isStale, run, setState, useEditor } from "./store"

const tabs = [["piece", "Chi tiết"], ["fabric", "Vải"], ["run", "Tối ưu"]] as const

/** Khung bên phải của chế độ 2D. */
export function Inspector({ problems }: { problems: Problems }) {
  const tab = useEditor(s => s.tab), marker = useEditor(activeMarker)
  return <>
    <Tabs value={tab} tabs={tabs} onChange={next => setState({ tab: next })} />
    {tab === "piece" ? <PieceInfo /> : tab === "fabric" ? <FabricFields settings={marker.settings} /> : <RunFields settings={marker.settings} />}
    <div className="mt-auto flex shrink-0 flex-col gap-2">
      {isStale(marker) && <Notice kind="warn" title="Cài đặt vải đã đổi">Các lần chạy cũ tính theo cài đặt trước. Nên giác lại.</Notice>}
      {!marker.job && <Status problems={problems} />}
    </div>
  </>
}

function Status({ problems }: { problems: Problems }) {
  const { items, settings } = useEditor(activeMarker), waiting = items.filter(i => !i.placed).length
  if (!isValid(problems)) {
    const { overlaps, outside, wrongWay } = problems
    const limit = `${num(settings.maxLength / 1000, settings.maxLength % 1000 ? 1 : 0)} m`
    return <Notice kind="bad" title="Sơ đồ chưa hợp lệ">{[
      overlaps && `${overlaps} chỗ chồng lấn`,
      outside.size && `${outside.size} chi tiết ra ngoài khổ vải hoặc quá ${limit}`,
      wrongWay.size && `${wrongWay.size} chi tiết sai chiều vải`,
    ].filter(Boolean).join(", ")}, tô đỏ trên sơ đồ</Notice>
  }
  if (waiting) return <Notice kind="warn" title={`Còn ${waiting} chi tiết chưa đặt`}>Xem ô viền đỏ trong khay</Notice>
  return <Notice kind="good" title="Sơ đồ hợp lệ">Không chồng lấn, không vượt khổ, đủ {items.length} chi tiết</Notice>
}

function PieceInfo() {
  const { items, job, settings } = useEditor(activeMarker), selection = useEditor(s => s.selection), nudge = useEditor(s => s.nudge)
  const chosen = items.filter(i => i.placed && selection.has(i.id)), [first] = chosen
  if (!first) return <p className="mt-2 text-muted">{job
    ? "Đang giác. Chi tiết sửa được sau khi chạy xong hoặc bấm Dừng."
    : "Bấm vào một chi tiết trên sơ đồ để xem và sửa. Kéo để dời, giữ Shift để chọn thêm."}</p>
  const one = chosen.length === 1, piece = pieces.get(first.piece)!, { box } = shapeOf(pieces, first)
  const locked = chosen.every(i => i.locked)
  const rows: [string, ReactNode][] = [
    ["Canh sợi", "Dọc biên"], ["Hướng", `${first.angle}°`], ["Được xoay", settings.direction === 2 ? "Không" : "0° và 180°"],
    ["Cách đầu bàn", `${cm(box.left)} cm`], ["Cách biên trên", `${cm(box.top)} cm`], ["Diện tích", `${num(piece.area / 100)} cm²`],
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
    <div className="grid grid-cols-2 gap-2 pt-0.5">
      <NumberField label="Biên mỗi bên" unit="cm" max={20} step={0.5} value={settings.margin / 10} onChange={v => changeSettings({ margin: v * 10 })} />
      <NumberField label="Khoảng cách" unit="mm" max={50} step={0.5} value={settings.gap} onChange={gap => changeSettings({ gap })} />
      <NumberField label="Đầu bàn" unit="cm" max={50} step={0.5} value={settings.endLoss / 10} onChange={v => changeSettings({ endLoss: v * 10 })} />
    </div>
    <div>
      <Row label="Khổ vải">{cm(settings.width, settings.width % 10 ? 1 : 0)} cm</Row>
      <Row label="Chiều vải">{directions[settings.direction].name}</Row>
    </div>
    <a href={markerHash(id, { whole, step: "order" })} className="font-semibold text-accent hover:underline">Sửa khổ vải, chiều vải</a>
  </>
}

function RunFields({ settings }: { settings: Settings }) {
  return <>
    <Choices label="Chế độ" value={settings.quick ? 1 : 0} options={[[1, "Ước tính nhanh"], [0, "Giác kỹ"]]} onChange={v => changeSettings({ quick: !!v })} />
    <div className="grid grid-cols-2 gap-2">
      <NumberField label="Thời gian tối đa" unit="giây" min={1} max={3600} value={settings.maxSeconds} onChange={maxSeconds => changeSettings({ maxSeconds })} />
      <NumberField label="Hiệu suất mục tiêu" unit="%" max={100} step={0.5} value={settings.goal} onChange={goal => changeSettings({ goal })} />
    </div>
    <Choices label="Dừng khi" value={settings.stopAtGoal ? 1 : 0} options={[[0, "Hết thời gian"], [1, "Đạt mục tiêu"]]}
      onChange={v => changeSettings({ stopAtGoal: !!v })} />
  </>
}
