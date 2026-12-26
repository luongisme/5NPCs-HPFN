import { sizes, type Ratio } from "./plan"

/** Số lượng đặt của một màu vải. */
export type ColorRow = { name: string; amounts: Ratio }

/** Đọc file Excel hoặc CSV thành các dòng ô chữ. File Excel chỉ đọc trang tính đầu tiên. */
export async function readTable(file: File): Promise<string[][]> {
  return /\.xlsx$/i.test(file.name) ? readXlsx(await file.arrayBuffer()) : readCsv(await file.text())
}

export function readCsv(text: string): string[][] {
  const lines = text.replace(/^\ufeff/, "").split(/\r?\n/).filter(line => line.trim())
  const mark = ["\t", ";", ","].find(m => lines[0]?.includes(m)) ?? ","
  return lines.map(line => line.split(mark).map(cell => cell.trim().replace(/^"(.*)"$/, "$1")))
}

/** File .xlsx là một file zip chứa XML. Đọc danh mục ở cuối zip rồi giải nén những phần cần dùng. */
async function readXlsx(buffer: ArrayBuffer): Promise<string[][]> {
  const view = new DataView(buffer), bytes = new Uint8Array(buffer), entries = new Map<string, { packed: boolean; data: Uint8Array<ArrayBuffer> }>()
  let end = buffer.byteLength - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  for (let i = 0, at = view.getUint32(end + 16, true), count = view.getUint16(end + 10, true); i < count; i++) {
    const nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true)
    const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    entries.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), {
      packed: view.getUint16(at + 10, true) === 8, data: bytes.subarray(from, from + view.getUint32(at + 20, true)),
    })
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  const open = async (name: string) => {
    const { packed, data } = entries.get(name)!, blob = new Blob([data])
    const text = await new Response(packed ? blob.stream().pipeThrough(new DecompressionStream("deflate-raw")) : blob).text()
    return new DOMParser().parseFromString(text, "text/xml")
  }
  const all = (node: Document | Element, tag: string) => [...node.getElementsByTagNameNS("*", tag)]
  const textOf = (node: Element) => all(node, "t").map(t => t.textContent).join("")

  const shared = entries.has("xl/sharedStrings.xml") ? all(await open("xl/sharedStrings.xml"), "si").map(textOf) : []
  const [sheet] = [...entries.keys()].filter(name => /^xl\/worksheets\/[^/]+\.xml$/.test(name))
    .sort((a, b) => a.length - b.length || (a < b ? -1 : 1))
  return all(await open(sheet), "row").map(row => {
    const cells: string[] = []
    for (const cell of all(row, "c")) {
      const letters = (cell.getAttribute("r") ?? "").replace(/\d/g, "")
      const column = letters ? [...letters].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1 : cells.length
      const type = cell.getAttribute("t"), value = all(cell, "v")[0]?.textContent ?? ""
      cells[column] = type === "s" ? shared[+value] : type === "inlineStr" ? textOf(cell) : value
    }
    return Array.from(cells, cell => cell ?? "")
  })
}

const isThousands = /^\d{1,3}(\.\d{3})+$/
const amount = (text: string) => Math.round(Number(isThousands.test(text) ? text.replaceAll(".", "") : text))

/** Tìm dòng tiêu đề có đủ tên cỡ. Không có tiêu đề thì hiểu cột đầu là màu, rồi các cỡ theo thứ tự. Bỏ qua dòng tổng. */
export function toColors(rows: string[][]): ColorRow[] {
  const plain = (cell: string) => cell.trim().toUpperCase()
  const head = rows.findIndex(row => sizes.every(size => row.some(cell => plain(cell) === size)))
  const columns = sizes.map((size, i) => head < 0 ? i + 1 : rows[head].findIndex(cell => plain(cell) === size))
  const tagged = head < 0 ? -1 : rows[head].findIndex(cell => /màu|color/i.test(cell))
  const nameColumn = tagged < 0 ? Math.max(0, Math.min(...columns) - 1) : tagged
  return rows.slice(head + 1).flatMap(row => {
    const name = (row[nameColumn] ?? "").trim(), cells = columns.map(i => (row[i] ?? "").trim())
    const filled = head < 0 ? cells.every(Boolean) : cells.some(Boolean)
    if (!name || /^tổng/i.test(name) || !filled || !cells.every(cell => /^[\d.]*$/.test(cell))) return []
    const amounts = Object.fromEntries(sizes.map((size, i) => [size, amount(cells[i])])) as Ratio
    return Object.values(amounts).every(Number.isFinite) ? [{ name, amounts }] : []
  })
}
