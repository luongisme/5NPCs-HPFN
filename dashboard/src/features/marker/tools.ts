import { ArrowLeftToLine, Combine, FoldHorizontal, Inbox, Lock, MousePointer2, RotateCw, Ruler, type LucideIcon } from "lucide-react"
import { run, setState, type Command, type Tool } from "./store"

type Entry = { id: Tool | Command; name: string; key: string; hint: string; Icon: LucideIcon }
export const tools: Entry[] = [
  { id: "select", name: "Chọn", key: "V", hint: "Chọn và kéo chi tiết. Giữ Shift để chọn nhiều", Icon: MousePointer2 },
  { id: "butt", name: "Áp sát", key: "S", hint: "Đẩy chi tiết đang chọn sang trái đến khi chạm", Icon: ArrowLeftToLine },
  { id: "turn", name: "Xoay", key: "R", hint: "Xoay 180°", Icon: RotateCw },
  { id: "group", name: "Nhóm", key: "G", hint: "Nhóm hoặc bỏ nhóm các chi tiết đang chọn", Icon: Combine },
  { id: "lock", name: "Khóa", key: "L", hint: "Khóa hoặc mở khóa vị trí", Icon: Lock },
  { id: "tray", name: "Về khay", key: "T", hint: "Trả chi tiết về khay", Icon: Inbox },
  { id: "ruler", name: "Đo", key: "M", hint: "Kéo trên sơ đồ để đo khoảng cách", Icon: Ruler },
  { id: "compact", name: "Nén", key: "C", hint: "Dồn các chi tiết chưa khóa sang trái", Icon: FoldHorizontal },
]
export const needsSelection = (id: Entry["id"]) => id !== "select" && id !== "ruler" && id !== "compact"

export function startTool(id: Entry["id"]) {
  if (id === "select" || id === "ruler") setState({ tool: id, selection: new Set() })
  else run(id)
}
