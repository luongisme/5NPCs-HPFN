import { matchingOrder, orderOf } from "../../demo/orders"
import { parseOrder, type Order } from "../../lib/order"
import { readTable, toOrdered } from "../../lib/orderTable"
import { num } from "./format"
import { setsPerPly } from "./layout"
import { markerHash, orderId } from "./place"
import {
  blockRunningOrder, getState, importOrder, openOrder, rememberOrder, runningOrderMessage,
  setOrdered, setState, toast, type ImportRow,
} from "./store"

type ReadFile = { name: string; stem: string } & ({ data: Order } | { rows: string[][] } | { error: string })

async function read(file: File): Promise<ReadFile> {
  const name = file.name, stem = name.replace(/\.[^.]+$/, "")
  try {
    if (/\.(csv|xlsx)$/i.test(name)) return { name, stem, rows: await readTable(file) }
    if (!/\.json$/i.test(name)) return { name, stem, error: "Chỉ nhận file JSON, CSV hoặc XLSX." }
    const parsed = parseOrder(await file.text())
    if (!parsed.ok) return { name, stem, error: parsed.errors[0] }
    const { data, hasWidth } = parsed.value
    if (data.pieces.every(p => data.estimated?.includes(p.size))) return { name, stem, error: "Đơn không có rập thật." }
    return { name, stem, data: hasWidth ? data : { ...data, W: 0 } }
  } catch {
    return { name, stem, error: "Không thể đọc nội dung file." }
  }
}

export function openImported(code: string, whole: boolean) {
  openOrder(code)
  location.hash = markerHash(orderId(code), { whole, step: "order" })
}

export function importStatus(width: number, total: number) {
  if (!width) return total ? "Thiếu khổ vải" : "Thiếu khổ vải và số lượng"
  return total ? "Đủ dữ liệu" : "Thiếu số lượng"
}

let lastImport: symbol
// Đọc xong cả lượt mới ghi vào kho. Nếu đã chọn lượt mới thì bỏ cả kết quả lẫn lỗi của lượt cũ.
export async function importFile(input: File | ArrayLike<File> | null, code: string, whole: boolean) {
  if (!input) return
  const files = "length" in input ? Array.from(input) : [input]
  if (!files.length) return
  const ticket = lastImport = Symbol(), batch = files.length > 1
  if (!batch && /\.(csv|xlsx)$/i.test(files[0].name) && blockRunningOrder(code)) return
  const results = await Promise.all(files.map(read))
  if (ticket !== lastImport) return

  // Đăng ký JSON trước khi ghép bảng, giữ thứ tự ban đầu cho danh sách hiển thị.
  const targets = new Map<string, string>(), imported: string[] = []
  const rows: ImportRow[] = []
  results.forEach((file, i) => {
    const { name, stem } = file
    if ("error" in file) rows[i] = { name, error: file.error }
    if (!("data" in file)) return
    const duplicate = targets.has(stem)
    const existing = batch && !duplicate && matchingOrder(stem, file.data)
    const separate = batch || !setsPerPly(file.data.order)
    const target = existing && getState().work[existing.code].busy ? existing.code
      : importOrder(stem, file.data, duplicate ? "new" : separate)
    targets.set(stem, target)
    imported.push(target)
    rows[i] = { name, code: target }
  })
  results.forEach((file, i) => {
    if (!("rows" in file)) return
    const { name, stem } = file, target = batch ? targets.get(stem) : code
    if (!target) {
      rows[i] = { name, error: "Không có file JSON cùng tên đọc được trong lượt này." }
      return
    }
    if (blockRunningOrder(target)) {
      rows[i] = { name, error: runningOrderMessage }
      return
    }
    const { sizes } = orderOf(target), table = toOrdered(file.rows, sizes)
    if (!table) {
      rows[i] = { name, error: `File cần cột cỡ như ${sizes.join(", ")} và số lượng hợp lệ.` }
      return
    }
    const undo = setOrdered(target, { ...Object.fromEntries(sizes.map(size => [size, 0])), ...table.ordered })
    rows[i] = { name, code: target }
    if (!batch) {
      rememberOrder(target)
      toast(`Đã nhập ${name}: ${num(setsPerPly(table.ordered))} sản phẩm${table.lines > 1 ? `, cộng từ ${table.lines} dòng` : ""}.`, undo, "Hoàn tác", target)
    }
  })
  if (!batch && "error" in rows[0]) return toast(`Không nhập được ${rows[0].name}. ${rows[0].error}`)
  if (!batch && !imported.length) return
  imported.forEach(rememberOrder)
  if (batch) setState({ imports: rows })
  const { settings, ordered } = getState()
  const missing = imported.find(id => !settings[id].width || !setsPerPly(ordered[id]))
  openImported(missing ?? imported[0] ?? code, whole)
}
