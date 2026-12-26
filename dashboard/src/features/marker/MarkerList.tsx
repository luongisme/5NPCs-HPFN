import { Dialog } from "../../components/ui"
import { meters, percent, ratioText } from "../../lib/format"
import { openMarker, useEditor } from "./store"

/** Danh sách sơ đồ của đơn, mở từ nút ở góc trái. */
export function MarkerList({ onClose }: { onClose: () => void }) {
  const markers = useEditor(s => s.markers), id = useEditor(s => s.id)
  return <Dialog title="Danh sách sơ đồ" wide onClose={onClose}>
    <table className="data-table">
      <thead><tr>{["Sơ đồ", "Cỡ ghép", "Hiệu suất", "Dài sơ đồ", "Số lần chạy"].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{markers.map(m => {
        const run = m.runs.find(r => r.id === m.run), open = () => { openMarker(m.id); onClose() }
        return <tr key={m.id} onClick={open} className={`cursor-pointer ${m.id === id ? "bg-accent-soft" : "hover:bg-panel"}`}>
          <td><button type="button" className="font-semibold">{m.name}</button></td>
          <td>{ratioText(m.ratio)}</td>
          <td>{run ? percent(run.efficiency) : "–"}</td>
          <td>{run ? `${meters(run.length)} m` : "–"}</td>
          <td>{m.runs.length}</td>
        </tr>
      })}</tbody>
    </table>
  </Dialog>
}
