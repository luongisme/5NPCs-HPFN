import file228 from "./orders/228.json"
import fileV3207 from "./orders/V3207-BLUE.json"
import file232161 from "./orders/232161.json"
import file282626 from "./orders/282626.json"
import file44720 from "./orders/44720.json"
import file54304 from "./orders/54304.json"
import file9968 from "./orders/9968.json"
import fileIN51 from "./orders/IN51.json"
import filePPJ from "./orders/PPJ-QJM-002-100CT.json"
import fileZ80252 from "./orders/Z80252.json"
import { toPiece, type Piece, type Pieces } from "../features/marker/layout"
import { sortedSizes, type Order, type OrderPiece, type Ratio } from "../lib/plan"

export type DemoOrder = {
  stem: string
  code: string
  name: string
  sample: boolean
  width: number
  ordered: Ratio
  sizes: string[]
  base: Order
  source: OrderPiece[]
  importedEstimates: OrderPiece[]
  pieceList: Piece[]
  pieces: Pieces
  pieceNames: string[]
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

export const keyOf = (code: string, { id, size }: Pick<OrderPiece, "id" | "size">) => JSON.stringify([code, size, id])
const names: Record<string, string> = { ...namesV3207, ...names228 }

function load(code: string, name: string, file: Order, sample = false): DemoOrder {
  const source = file.pieces.filter(p => !file.estimated?.includes(p.size))
  const importedEstimates = file.pieces.filter(p => file.estimated?.includes(p.size))
  const real = new Set(source.map(p => p.size))
  const sizes = sortedSizes([...real, ...Object.keys(file.order)])
  const ordered = Object.fromEntries(sizes.map(s => [s, Object.hasOwn(file.order, s) ? file.order[s] : 0]))
  const base = { W: file.W, pieces: source, order: Object.fromEntries(Object.entries(ordered).filter(([s]) => real.has(s))) }
  // Nếu chỉ đặt cỡ ước tính, tải rập thật với một bộ rồi gửi đúng đơn qua /variant.
  if (source.length && !Object.values(base.order).some(n => n > 0)) base.order[source[0].size] = 1
  const pieceList = source.map(p => makePiece(code, p))
  return { stem: code, code, name, sample, width: file.W, ordered, sizes, source, importedEstimates, base, pieceList,
    pieces: new Map(pieceList.map(p => [p.key, p])), pieceNames: [...new Set(pieceList.map(p => p.name))] }
}

export function makePiece(code: string, p: OrderPiece) {
  const id = p.id.replace("-DX", "")
  return { ...toPiece(p, Object.hasOwn(names, id) ? names[id] : id), key: keyOf(code, p) }
}

// Giữ thứ tự chi tiết trong yêu cầu V3207 cũ dù file gốc xếp lại các mảnh.
const sequence = ["FRL", "FRR", "BKTR", "BKR", "LN", "BKYK", "FRPT2", "FRPT2-DX", "FRPK1", "FRPK1-DX",
  "TUITR", "TUING", "FLYD", "FLYC", "NEP", "NEP-DX", "DAP", "COI"]
const v3207 = fileV3207 as unknown as Order
const sizesV3207 = sortedSizes(Object.keys(v3207.order))
const piecesV3207 = v3207.pieces.toSorted((a, b) => sizesV3207.indexOf(a.size) - sizesV3207.indexOf(b.size)
  || sequence.indexOf(a.id) - sequence.indexOf(b.id))

export const samples = [
  load("228", "Quần jean, vải chính", file228 as unknown as Order, true),
  load("V3207-BLUE", "Quần short, vải chính", { ...v3207, pieces: piecesV3207 }, true),
  load("232161", "232161", file232161 as unknown as Order, true),
  load("282626", "282626", file282626 as unknown as Order, true),
  load("44720", "44720", file44720 as unknown as Order, true),
  load("54304", "54304", file54304 as unknown as Order, true),
  load("9968", "9968", file9968 as unknown as Order, true),
  load("IN51", "IN51", fileIN51 as unknown as Order, true),
  load("PPJ-QJM-002-100CT", "PPJ-QJM-002-100CT", filePPJ as unknown as Order, true),
  load("Z80252", "Z80252", fileZ80252 as unknown as Order, true),
]
export const orders = [...samples]
export const orderOf = (code: string) => orders.find(o => o.code === code)!
export const pieces: Pieces = new Map(orders.flatMap(o => [...o.pieces]))

function register(order: DemoOrder) {
  const index = orders.findIndex(o => o.code === order.code)
  if (index < 0) orders.push(order)
  else {
    for (const key of orders[index].pieces.keys()) if (!order.pieces.has(key)) pieces.delete(key)
    orders[index] = order
  }
  for (const [key, piece] of order.pieces) pieces.set(key, piece)
  return order
}

export function setSizes(code: string, sizes: string[]) {
  const order = orderOf(code)
  orders[orders.indexOf(order)] = { ...order, sizes }
}

export function includeEstimates(code: string, list: OrderPiece[]) {
  const order = orderOf(code), real = new Set(order.source.map(p => p.size))
  const map = new Map(order.pieces)
  for (const p of list) if (!real.has(p.size)) {
    const piece = makePiece(code, p)
    map.set(piece.key, { ...piece, estimated: true })
  }
  const pieceList = [...map.values()]
  register({ ...order, pieces: map, pieceList, pieceNames: [...new Set(pieceList.map(p => p.name))] })
}

// Khổ và rập thật đã nằm trong base. Giữ cả số lượng và rập ước tính của tệp gốc.
export type OrderIdentity = Pick<DemoOrder, "stem" | "ordered" | "importedEstimates">
export const identityOf = ({ stem, ordered, importedEstimates }: DemoOrder): OrderIdentity =>
  ({ stem, ordered, importedEstimates })

const quantities = (order: Ratio) => JSON.stringify(Object.entries(order).filter(([, n]) => n > 0).sort())
const pattern = (list: OrderPiece[]) => list.map(p => JSON.stringify([p.size, p.id, p.quantity, p.vertices, "angles" in p ? p.angles : null])).sort().join("\n")

const samePatterns = (a: OrderPiece[], b: OrderPiece[]) => a === b || pattern(a) === pattern(b)

export function sameOrderFile(a: OrderIdentity, base: Order, b: OrderIdentity, other: Order) {
  return a.stem === b.stem && base.W === other.W && quantities(a.ordered) === quantities(b.ordered)
    && samePatterns(base.pieces, other.pieces) && samePatterns(a.importedEstimates, b.importedEstimates)
}

export function matchingOrder(name: string, file: Order) {
  const pieces = file.pieces.filter(p => !file.estimated?.includes(p.size))
  const importedEstimates = file.pieces.filter(p => file.estimated?.includes(p.size))
  const identity = { stem: name, ordered: file.order, importedEstimates }
  return orders.find(o => sameOrderFile(o, o.base, identity, { ...file, pieces }))
}

export function addOrder(name: string, file: Order) {
  let code = name
  for (let n = 2; orders.some(o => o.code === code); n++) code = `${name} (${n})`
  return register({ ...load(code, code, file), stem: name })
}
