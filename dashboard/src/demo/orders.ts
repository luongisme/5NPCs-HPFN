import file228 from "../../../data/sample/228.json"
import recorded228 from "./228-runs.json"
import fileV3207 from "./V3207-BLUE.json"
import type { PlanKey } from "../features/marker/cutplan"
import { toPiece, type Angle, type Piece, type Pieces } from "../features/marker/layout"
import type { Order, Ratio } from "../lib/plan"

// Bản mẫu chưa nối lõi. Hai đơn của đề và các sơ đồ thật đã ghi lại, dùng để xem và phát lại.

/** Thứ tự chi tiết trong file đơn, vị trí (mm) và góc. */
export type RecordedPlacement = [piece: number, tx: number, ty: number, angle: Angle]
export type Frame = { at: number; placements: RecordedPlacement[] }
type RecordedMarker = {
  ratio: Ratio
  /** Số lớp, khi đơn không có phương án cắt để lấy số lớp. */
  plies?: number
  /** Sơ đồ đã có sẵn, bản giác thử 15 giây và các bước của bản giác 100 giây, nếu có. */
  planned: RecordedPlacement[]
  draft?: RecordedPlacement[]
  frames?: Frame[]
}
/** Thời gian lập cả hai phương án, và mỗi phương án dùng sơ đồ nào, trải bao nhiêu lớp. */
type CutPlans = { seconds: number; plans: Record<PlanKey, [marker: number, plies: number][]> }
export type DemoOrder = {
  code: string
  name: string
  ordered: Ratio
  /** Khổ vải của đơn, mm. */
  width: number
  pieceList: Piece[]
  pieces: Pieces
  pieceNames: string[]
  recorded: RecordedMarker[]
  cutting?: CutPlans
}

// Đề chỉ ghi mã chi tiết. Tên tiếng Việt suy từ mã và hình dạng.
const names228: Record<string, string> = {
  FRP: "Thân trước", FRT: "Thân trước", BK: "Thân sau", WB: "Cạp", YOK: "Cầu vai sau", BKP: "Túi sau",
  FAC: "Đáp túi", COIN: "Túi đồng hồ", FLY: "Baget", FLY2: "Baget", PASS: "Dây passant", DEM: "Miếng đệm",
}
const namesV3207: Record<string, string> = {
  FRL: "Thân trước", FRR: "Thân trước", BKTR: "Thân sau", BKR: "Thân sau", LN: "Cạp", BKYK: "Cầu vai sau",
  FRPT2: "Lót túi", FRPK1: "Túi trước", TUITR: "Túi trong", TUING: "Túi ngoài", FLYD: "Baget", FLYC: "Baget",
  NEP: "Nẹp", DAP: "Đáp túi", COI: "Túi đồng hồ",
}

function load(code: string, name: string, order: Order, names: Record<string, string>, recorded: RecordedMarker[], cutting?: CutPlans): DemoOrder {
  const pieceList = order.pieces.map(p => ({ ...toPiece(p, names[p.id.replace("-DX", "")] ?? p.id), key: `${code}|${p.size}|${p.id}` }))
  return {
    code, name, ordered: order.order as Ratio, width: order.W, pieceList, recorded, cutting,
    pieces: new Map(pieceList.map(p => [p.key, p])), pieceNames: [...new Set(Object.values(names))],
  }
}

const runs = recorded228 as unknown as CutPlans & { markers: RecordedMarker[] }
const blue = fileV3207 as unknown as Order & { markers: RecordedMarker[] }
export const orders: DemoOrder[] = [
  load("228", "Quần jean, vải chính", file228 as unknown as Order, names228, runs.markers, runs),
  load("V3207-BLUE", "Quần short, vải chính", blue, namesV3207, blue.markers),
]
export const orderOf = (code: string) => orders.find(o => o.code === code)!

/** Chi tiết của mọi đơn, tra theo khóa. */
export const pieces: Pieces = new Map(orders.flatMap(o => [...o.pieces]))
