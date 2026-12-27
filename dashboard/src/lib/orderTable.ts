import { sizes as ladder, type Ratio } from "./plan"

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

/**
 * Tìm dòng tiêu đề có tên cỡ rồi cộng các dòng bên dưới theo từng cỡ, ví dụ khi đơn tách theo màu.
 * Bỏ dòng tổng: dòng ghi chữ tổng, hoặc dòng không có tên trong khi các dòng khác có. Trả về null khi không có dòng nào đọc được.
 */
export function toOrdered(rows: string[][], knownSizes: readonly string[] = []): { ordered: Ratio; lines: number } | null {
  const plain = (cell: string) => cell.trim().toUpperCase()
  const names = new Map(knownSizes.map(size => [plain(size), size]))
  const known = new Set([...ladder, "2XL", "3XL", ...names.keys()])
  const numeric = (cell: string) => /^\d+(\.\d+)?$/.test(plain(cell))
  const letters = rows.findIndex(row => row.some(cell => known.has(plain(cell))))
  const head = letters >= 0 ? letters : rows.findIndex(row => row.length > 1 && row.some(numeric))
  if (head < 0) return null
  const sizes = rows[head].map(plain).filter(s => known.has(s) || numeric(s))
  if (new Set(sizes).size !== sizes.length) return null
  const columns = sizes.map(size => rows[head].findIndex(cell => plain(cell) === size))
  const read = rows.slice(head + 1).flatMap(row => {
    const cells = columns.map(i => (row[i] ?? "").trim()), names = row.filter((cell, i) => !columns.includes(i) && /\p{L}/u.test(cell))
    if (!cells.some(Boolean) || !cells.every(cell => /^[\d.]*$/.test(cell)) || names.some(name => /^\s*(tổng|cộng|total)/i.test(name))) return []
    const amounts = cells.map(amount)
    return amounts.every(Number.isFinite) ? [{ named: names.length > 0, amounts }] : []
  })
  const lines = read.some(row => row.named) ? read.filter(row => row.named) : read
  if (!lines.length) return null
  return { ordered: Object.fromEntries(sizes.map((size, i) => [names.get(size) ?? size, lines.reduce((sum, row) => sum + row.amounts[i], 0)])) as Ratio, lines: lines.length }
}
