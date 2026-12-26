import type { OptionDetail, ServerOrder } from "../../lib/api.ts";
import { num } from "../../lib/format.ts";
import { produced } from "../../lib/runs.ts";
import { Panel, PanelHeader, SizeSwatch } from "../../components/Controls.tsx";

const cell = "py-2.5 px-3.5 font-(--mono) tabular-nums";

/** One line per marker: sets of each size, plies of each spread, length and efficiency. */
export function PlanTable({
  detail,
  order,
  sizes,
  shownId,
  onShow,
}: {
  detail: OptionDetail;
  order: ServerOrder;
  sizes: string[];
  shownId: number | null;
  onShow: (markerId: number) => void;
}) {
  const made = produced(detail);
  return (
    <Panel>
      <PanelHeader title="Kế hoạch cắt" meta={`${detail.markers.length} sơ đồ`} />
      <div className="overflow-x-auto">
        <table className="w-full border-collapse whitespace-nowrap text-right text-[13px]">
          <thead className="text-(--fg-muted)">
            <tr className="border-b border-(--border)">
              <th className="py-2.5 px-3.5 text-left font-semibold">Sơ đồ</th>
              {sizes.map((s) => (
                <th key={s} className="py-2.5 px-3.5 font-semibold">
                  <SizeSwatch size={s} sizes={sizes} />
                  {s}
                </th>
              ))}
              <th className="py-2.5 px-3.5 font-semibold">Lớp từng bàn</th>
              <th className="py-2.5 px-3.5 font-semibold">Dài</th>
              <th className="py-2.5 px-3.5 font-semibold">Tận dụng</th>
            </tr>
          </thead>
          <tbody>
            {detail.markers.map((m) => (
              <tr
                key={m.marker_id}
                className={`border-b border-(--border) ${m.marker_id === shownId ? "bg-(--primary-soft)" : "hover:bg-(--bg)"}`}
              >
                <th className="py-1.5 px-3.5 text-left">
                  <button
                    type="button"
                    aria-current={m.marker_id === shownId ? "true" : undefined}
                    className="border-0 bg-transparent py-1 px-0 text-(--primary) font-semibold cursor-pointer hover:underline"
                    onClick={() => onShow(m.marker_id)}
                  >
                    Sơ đồ {m.marker_id}
                  </button>
                </th>
                {sizes.map((s) => (
                  <td key={s} className={cell}>
                    {m.ratio.find((r) => r.size === s)?.sets || "–"}
                  </td>
                ))}
                <td className={cell}>{m.spreads.join(" + ")}</td>
                <td className={cell}>{num(m.length_m, 3)} m</td>
                <td className={cell}>{num(m.efficiency, 2)}%</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <th className="py-2.5 px-3.5 text-left">Cắt / đặt</th>
              {sizes.map((s) => {
                const want = order.order.find((o) => o.size === s)?.quantity ?? 0;
                const got = made.get(s) ?? 0;
                return (
                  <td key={s} className={`${cell} ${got === want ? "text-(--success)" : "text-(--danger)"}`}>
                    {num(got)}/{num(want)}
                  </td>
                );
              })}
              <td colSpan={3} />
            </tr>
          </tfoot>
        </table>
      </div>
    </Panel>
  );
}
