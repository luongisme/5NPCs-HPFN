import { cm, num } from "./format"
import { defaults, fabricOf, type Fabric } from "./layout"

/** Mẫu cài đặt vải do người dùng đặt tên, giữ trong trình duyệt. */
export type Preset = { title: string; fabric: Fabric; price: number | null }

export const directions = [
  { name: "Hai chiều", note: "Mỗi chi tiết xoay 0° hoặc 180°" },
  { name: "Một chiều theo bó", note: "Các chi tiết của một sản phẩm cùng chiều" },
  { name: "Một chiều cả sơ đồ", note: "Không xoay, dùng cho vải có tuyết" },
]
export const prints = ["Trơn", "Kẻ dọc", "Kẻ ngang", "Caro"]

const storageKey = "hpfn-fabric-presets", standard = fabricOf(defaults)

export function loadPresets(): Preset[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]")
    return Array.isArray(saved) ? saved.filter(p => typeof p?.title === "string" && p.fabric)
      .map(({ title, fabric, price }) => ({ title, fabric: { ...standard, ...fabric }, price: price ?? null })) : []
  } catch {
    return []
  }
}
/** Trả về false khi trình duyệt không cho lưu. */
export function storePresets(presets: Preset[]) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(presets))
    return true
  } catch {
    return false
  }
}

const key = (title: string) => title.trim().toLowerCase()
export const findPreset = (presets: Preset[], title: string) => presets.find(p => key(p.title) === key(title))
/** Thêm mẫu, hoặc thay mẫu đã có cùng tên. */
export const addPreset = (presets: Preset[], preset: Preset) =>
  [...presets.filter(p => key(p.title) !== key(preset.title)), preset].sort((a, b) => a.title.localeCompare(b.title, "vi"))
export const samePreset = (a: Omit<Preset, "title">, b: Omit<Preset, "title">) =>
  a.price === b.price && (Object.keys(standard) as (keyof Fabric)[]).every(k => a.fabric[k] === b.fabric[k])

/** Các thông số ít dùng đang khác mặc định, viết thành chữ. */
export function changesOf(fabric: Fabric) {
  const plain = (value: number) => num(value, value % 1 ? 1 : 0)
  const rows: [keyof Fabric, string][] = [
    ["maxLength", `dài sơ đồ tối đa ${plain(fabric.maxLength / 1000)} m`], ["maxPlies", `số lớp mỗi bàn ${fabric.maxPlies}`],
    ["shrinkX", `độ co dọc ${plain(fabric.shrinkX)} %`], ["shrinkY", `độ co ngang ${plain(fabric.shrinkY)} %`],
    ["print", `hoa văn ${prints[fabric.print].toLowerCase()}`],
  ]
  return rows.filter(([k]) => fabric[k] !== standard[k]).map(([, text]) => text)
}
export const summarize = ({ width, direction }: Fabric) => `Khổ ${cm(width, width % 10 ? 1 : 0)} cm, ${directions[direction].name.toLowerCase()}`
