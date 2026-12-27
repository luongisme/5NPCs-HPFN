import { ROWS, SHORT_ROWS, averageB, averageC, averageConditions, averageNow, bench, num, totalMetres } from "../lib/data.ts"
import { SectionHeading } from "../components/SectionHeading.tsx"

export function ResultsSection() {
  const best = ROWS[0], lowest = ROWS[ROWS.length - 1]
  const facts = [
    { value: `${num(averageNow, 2)}%`, label: `hiệu suất trung bình ${num(ROWS.length)} đơn, ${averageConditions}` },
    { value: `${num(best.a, 2)}%`, label: `cao nhất, đơn ${best.order}` },
    { value: `${num(lowest.a, 2)}%`, label: `thấp nhất, đơn ${lowest.order}` },
  ]
  return (
    <section id="ket-qua" className="section-pad bg-mist">
      <div className="container-site">
        <SectionHeading
          title={`Kết quả trên ${num(ROWS.length)} đơn hàng`}
          lead={`Luật tự do (hai chiều), tối đa 80 lớp và bàn dài 8 m. ${num(ROWS.length - SHORT_ROWS.length)} đơn chạy ${num(bench.minutes)} phút với ${num(bench.threads)} luồng trên máy chủ của trường. ${SHORT_ROWS.map((r) => `Riêng ${r.order} chạy ${r.minutes} phút với ${r.threads} luồng trên máy của đội.`).join(" ")} Các lần chạy ${num(5)} phút ở phần trên là phép đo khác, không so trực tiếp với bảng này.`}
        />
        <dl className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-x-8 gap-y-5">
          {facts.map((f) => (
            <div key={f.label} className="flex flex-col border-t-2 border-navy-950 pt-3">
              <dt className="order-2 mt-1 text-[15px] leading-[1.4] text-ink-soft">{f.label}</dt>
              <dd className="order-1 font-head font-bold text-[34px] lg:text-[44px] leading-[1.1] text-navy-950 tabular whitespace-nowrap">
                {f.value}
              </dd>
            </div>
          ))}
        </dl>
        <div role="region" aria-label="Bảng kết quả từng đơn" tabIndex={0} className="mt-10 overflow-x-auto min-w-0 bg-white border border-line rounded-[5px]">
          <table className="w-full min-w-[720px] text-left text-[15px] border-collapse">
            <thead>
              <tr className="border-b-2 border-navy-950 text-navy-950 font-head align-bottom">
                <th scope="col" className="py-3 px-4">Đơn hàng</th>
                <th scope="col" className="py-3 px-3 text-right">Phương án A</th>
                <th scope="col" className="py-3 px-3 text-right">Vải của A</th>
                <th scope="col" className="py-3 px-3 text-right">Phương án B</th>
                <th scope="col" className="py-3 px-4 text-right">Phương án C</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {ROWS.map((r) => (
                <tr key={r.order} className="border-b border-line">
                  <th scope="row" className="py-2.5 px-4 font-medium text-navy-950 whitespace-nowrap">{r.order}{r.minutes ? <span className="ml-2 text-[14px] font-normal text-ink-soft">{`chạy ${r.minutes} phút`}</span> : null}</th>
                  <td className="py-2.5 px-3 text-right font-bold text-navy-950">{`${num(r.a, 2)}%`}</td>
                  <td className="py-2.5 px-3 text-right">{`${num(r.metres, 2)} m`}</td>
                  <td className="py-2.5 px-3 text-right">{`${num(r.b, 2)}%`}</td>
                  <td className="py-2.5 px-4 text-right">{`${num(r.c, 2)}%`}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="tabular">
              <tr className="border-t-2 border-navy-950 font-bold text-navy-950">
                <th scope="row" className="py-3 px-4 whitespace-nowrap">{`Chung ${num(ROWS.length)} đơn`}</th>
                <td className="py-3 px-3 text-right">{`${num(averageNow, 2)}%`}</td>
                <td className="py-3 px-3 text-right">{`${num(totalMetres, 2)} m`}</td>
                <td className="py-3 px-3 text-right">{`${num(averageB, 2)}%`}</td>
                <td className="py-3 px-4 text-right">{`${num(averageC, 2)}%`}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-3 text-[14px] leading-[1.6] text-ink-soft">
          Dòng chung là trung bình cộng hiệu suất của từng đơn và tổng số mét vải. Riêng đơn 44720: một sơ đồ một lớp được tách làm hai sau khi đo để vừa bàn 8 m. Số trong bảng là số sau khi tách.
        </p>
      </div>
    </section>
  )
}
