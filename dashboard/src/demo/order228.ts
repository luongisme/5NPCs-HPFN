import orderFile from "../../../data/sample/228.json"
import recordedFile from "./228-runs.json"
import type { PlanKey } from "../features/marker/cutplan"
import { toPiece, type Angle } from "../features/marker/layout"
import type { Order, Ratio } from "../lib/plan"

// Bản mẫu chưa nối lõi. Đơn 228 của đề và các lần giác thật đã ghi lại, dùng để phát lại.

/** Thứ tự chi tiết trong file đơn, vị trí (mm) và góc. */
export type RecordedPlacement = [piece: number, tx: number, ty: number, angle: Angle]
export type Frame = { at: number; placements: RecordedPlacement[] }
type Recorded = {
  /** Thời gian lập cả hai phương án. */
  seconds: number
  /** Sơ đồ nào, trải bao nhiêu lớp. */
  plans: Record<PlanKey, [marker: number, plies: number][]>
  markers: {
    ratio: Ratio
    /** Sơ đồ trong phương án, bản giác thử 15 giây nếu có, và các bước của bản giác 100 giây. */
    planned: RecordedPlacement[]
    draft?: RecordedPlacement[]
    frames: Frame[]
  }[]
}

// Đề chỉ ghi mã. Tên tiếng Việt suy từ mã và hình dạng chi tiết.
const names: Record<string, string> = {
  FRP: "Thân trước", FRT: "Thân trước", BK: "Thân sau", WB: "Cạp", YOK: "Cầu vai sau", BKP: "Túi sau",
  FAC: "Đáp túi", COIN: "Túi đồng hồ", FLY: "Baget", FLY2: "Baget", PASS: "Dây passant", DEM: "Miếng đệm",
}
export const pieceNames = [...new Set(Object.values(names))]

export const order = orderFile as unknown as Order
export const ordered = order.order as Ratio
export const pieceList = order.pieces.map(p => toPiece(p, names[p.id.replace("-DX", "")] ?? p.id))
export const pieces = new Map(pieceList.map(p => [p.key, p]))
export const recorded = recordedFile as unknown as Recorded
export const recordedWidth = order.W
