import { useEffect, useRef, useState } from "react"
import { ChevronDown } from "lucide-react"
import { JOBS, MODES, SIZES, data, num, type Mode } from "../lib/data.ts"
import { SectionHeading } from "../components/SectionHeading.tsx"
import { MarkerSvg } from "../components/MarkerSvg.tsx"

type ResultsSectionProps = {
  selectedJob: string
  onSelectJob: (jobName: string) => void
}

const BAR_MIN = 70
const BAR_MAX = 100

export function ResultsSection({ selectedJob, onSelectJob }: ResultsSectionProps) {
  const [mode, setMode] = useState<Mode>("free")
  const strip = useRef<HTMLDivElement>(null)

  // On phones the codes are one sideways row: keep the chosen one in view without moving the page.
  useEffect(() => {
    const row = strip.current
    const chip = row?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (row && chip) row.scrollLeft += chip.getBoundingClientRect().left - row.getBoundingClientRect().left - 40
  }, [selectedJob])

  const jobNames = JOBS
  const how = data.how.run
  const job = data.files[selectedJob]
  const run = job.r[mode]
  const baseL = job.r.all.L
  const maxL = Math.max(job.r.all.L, job.r.set.L, job.r.free.L)
  const diff = baseL - run.L
  const totalDiagrams = jobNames.length * MODES.length

  let noteText: string
  if (mode === "all") {
    noteText =
      "Đây là luật gốc (tất cả mảnh cùng một chiều). Chọn hai luật còn lại để xem phần vải bớt được gạch chéo đỏ ở mép phải."
  } else if (diff > 0.5) {
    noteText = `Bớt được ${num(Math.round(diff))} mm (${num((diff / baseL) * 100, 1)}%) so với luật tất cả một chiều (${num(Math.round(baseL))} mm).`
  } else if (diff < -0.5) {
    noteText = `Mã này dài hơn luật tất cả một chiều ${num(Math.round(Math.abs(diff)))} mm (${num((Math.abs(diff) / baseL) * 100, 1)}%). Mỗi luật chỉ chạy một lượt nên kết quả từng mã có thể xê dịch.`
  } else {
    noteText = `Chiều dài bằng luật tất cả một chiều (${num(Math.round(baseL))} mm).`
  }

  return (
    <section id="ket-qua" className="section-pad bg-mist">
      <div className="container-site">
        <SectionHeading
          title={`Kết quả trên ${num(jobNames.length)} mã hàng`}
          lead={`Mỗi mã chạy với ${num(MODES.length)} luật chiều vải. Cả ${num(totalDiagrams)} sơ đồ đều hợp lệ khi kiểm lại bằng một chương trình riêng.`}
        />

        {/* Joined 3-cell rule bar */}
        <div
          id="modes"
          role="group"
          aria-label="Luật xoay"
          className="mt-8 md:mt-10 grid grid-cols-3 rounded-[5px] overflow-hidden border border-line bg-white divide-x divide-line"
        >
          {MODES.map((m) => {
            const active = mode === m.key
            const [totMm, avgEff] = data.tot[m.key]
            return (
              <button
                key={m.key}
                type="button"
                aria-pressed={active}
                onClick={() => setMode(m.key)}
                className={`min-h-[44px] min-w-0 p-3 md:p-6 lg:p-7 text-left transition-opacity duration-200 hover:opacity-90 cursor-pointer flex flex-col justify-between ${
                  active
                    ? "bg-navy-950 text-white surface-dark"
                    : "bg-white text-navy-950"
                }`}
              >
                <span
                  className={`font-head font-bold text-[14px] md:text-[16px] leading-[1.3] ${
                    active ? "text-deg0" : "text-ink-soft"
                  }`}
                >
                  {m.label}
                </span>
                <div className="mt-2 md:mt-3 flex flex-col md:flex-row md:flex-wrap md:items-baseline md:justify-between gap-x-4 gap-y-0.5 md:gap-y-1 tabular">
                  <span className="font-head font-bold text-[22px] sm:text-[24px] md:text-[40px] lg:text-[48px] leading-[1.1]">
                    {`${num(avgEff, 1)}%`}
                  </span>
                  <span
                    className={`text-[14px] md:text-[15px] leading-[1.35] md:whitespace-nowrap ${
                      active ? "text-deg0" : "text-ink-soft"
                    }`}
                  >
                    {`Tổng ${num(totMm / 1000, 2)} m`}
                  </span>
                </div>
              </button>
            )
          })}
        </div>

        {/* Left: 10-row job list (scroll strip on phones). Right: marker + 4 facts */}
        <div id="so-do-ma" className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          <div className="lg:col-span-4 min-w-0">
            <div
              ref={strip}
              role="group"
              aria-label="Chọn mã hàng"
              className="flex flex-row overflow-x-auto gap-2 pb-2 lg:flex-col lg:overflow-visible lg:gap-0 lg:pb-0 lg:border-t lg:border-line"
            >
              {jobNames.map((name) => {
                const item = data.files[name]
                const eff = item.r[mode].e
                const pct = Math.max(
                  0,
                  Math.min(100, ((eff - BAR_MIN) / (BAR_MAX - BAR_MIN)) * 100),
                )
                const active = name === selectedJob
                return (
                  <button
                    key={name}
                    type="button"
                    data-job={name}
                    aria-pressed={active}
                    onClick={() => onSelectJob(name)}
                    className={`shrink-0 min-w-[138px] lg:min-w-0 lg:w-full min-h-[44px] px-3.5 py-2.5 lg:py-3 text-left transition-opacity duration-200 hover:opacity-90 cursor-pointer rounded-[5px] lg:rounded-none border lg:border-0 lg:border-b ${
                      active
                        ? "bg-navy-950 text-white border-navy-950 lg:border-navy-950 surface-dark"
                        : "bg-white lg:bg-transparent text-navy-950 border-line lg:border-line"
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2 tabular">
                      <span className="font-head font-bold text-[15px]">{name}</span>
                      <span
                        className={`text-[14px] font-medium whitespace-nowrap ${
                          active ? "text-deg0" : "text-ink-soft"
                        }`}
                      >
                        {`${num(eff, 1)}%`}
                      </span>
                    </div>
                    <div
                      aria-hidden="true"
                      className={`mt-1.5 h-1.5 w-full rounded-[5px] overflow-hidden ${
                        active ? "bg-white/20" : "bg-line"
                      }`}
                    >
                      <div
                        className={`h-full rounded-[5px] ${
                          active ? "bg-red-brand" : "bg-navy-700"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                )
              })}
            </div>
            <p className="mt-2.5 text-[14px] text-ink-soft">
              {`Trục thanh đo từ ${num(BAR_MIN)}% đến ${num(BAR_MAX)}%.`}
            </p>
          </div>

          <div className="lg:col-span-8 min-w-0">
            <div className="bg-white rounded-[5px] shadow-card p-3 sm:p-5 min-w-0">
              <MarkerSvg
                id="result-marker"
                shapes={job.s}
                poses={run.p}
                clothWidth={job.W}
                length={run.L}
                viewLength={maxL}
                compareLength={mode !== "all" ? baseL : undefined}
                showDimensions
                title={`Sơ đồ mã ${selectedJob}, ${MODES.find((m) => m.key === mode)?.label}, dài ${num(Math.round(run.L))} mm, hiệu suất ${num(run.e, 1)}%`}
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <p
                id="job-note"
                className={`text-[15px] font-medium ${
                  mode !== "all" && diff < -0.5 ? "text-red-deep" : "text-navy-950"
                }`}
              >
                {noteText}
              </p>

              {mode !== "all" && diff > 0.5 ? (
                <div className="flex items-center gap-2 text-[14px] text-ink-soft shrink-0">
                  <span
                    aria-hidden="true"
                    className="inline-block w-4 h-4 rounded-[2px] swatch-hatch shrink-0"
                  />
                  <span>Vùng gạch chéo: phần vải bớt được</span>
                </div>
              ) : null}
            </div>

            <dl
              id="job-facts"
              className="mt-6 pt-5 border-t border-line grid grid-cols-2 sm:grid-cols-4 gap-5"
            >
              <div>
                <dt className="text-[14px] text-ink-soft">Chiều dài sơ đồ</dt>
                <dd className="mt-1 font-head font-bold text-[20px] leading-[1.2] text-navy-950 tabular">
                  {`${num(Math.round(run.L))}\u00a0mm`}
                  <span className="block text-[14px] font-body font-normal text-ink-soft mt-0.5">
                    {`${num(run.L / 1000, 2)}\u00a0m`}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-[14px] text-ink-soft">Hiệu suất vải</dt>
                <dd className="mt-1 font-head font-bold text-[20px] leading-[1.2] text-navy-950 tabular">
                  {`${num(run.e, 1)}%`}
                </dd>
              </div>
              <div>
                <dt className="text-[14px] text-ink-soft">Số mảnh</dt>
                <dd className="mt-1 font-head font-bold text-[20px] leading-[1.2] text-navy-950 tabular">
                  {`${num(run.p.length)} mảnh`}
                </dd>
              </div>
              <div>
                <dt className="text-[14px] text-ink-soft">Khổ vải</dt>
                <dd className="mt-1 font-head font-bold text-[20px] leading-[1.2] text-navy-950 tabular">
                  {`${num(job.W)}\u00a0mm`}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Full table and measurement conditions as hairline disclosure */}
        <details className="hpfn-details mt-12 border-t border-b border-line">
          <summary className="min-h-[52px] py-4 flex items-center justify-between gap-3 cursor-pointer font-head font-bold text-[16px] text-navy-950 hover:opacity-80 transition-opacity duration-200">
            <span>{`Bảng số liệu đầy đủ (${num(jobNames.length)} mã hàng) và cách đo`}</span>
            <ChevronDown className="hpfn-chevron w-5 h-5 text-navy-950 shrink-0" aria-hidden="true" />
          </summary>
          <div className="pb-6 pt-2 space-y-4">
            <div className="overflow-x-auto min-w-0">
              <table className="w-full min-w-[640px] text-left text-[14px] border-collapse">
                <thead>
                  <tr className="border-b-2 border-navy-950 text-navy-950 font-head">
                    <th className="py-2.5 pr-4">Mã hàng</th>
                    <th className="py-2.5 px-3 text-right">Một chiều</th>
                    <th className="py-2.5 px-3 text-right">Mỗi bộ</th>
                    <th className="py-2.5 px-3 text-right">Tự do</th>
                    <th className="py-2.5 pl-3 text-right">Tự do − Một chiều</th>
                  </tr>
                </thead>
                <tbody className="tabular">
                  {jobNames.map((name) => {
                    const item = data.files[name]
                    const delta = item.r.free.L - item.r.all.L
                    return (
                      <tr key={name} className="border-b border-line">
                        <td className="py-2.5 pr-4 font-medium text-navy-950">{name}</td>
                        <td className="py-2.5 px-3 text-right">
                          {`${num(item.r.all.L / 1000, 2)} m · ${num(item.r.all.e, 1)}%`}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {`${num(item.r.set.L / 1000, 2)} m · ${num(item.r.set.e, 1)}%`}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {`${num(item.r.free.L / 1000, 2)} m · ${num(item.r.free.e, 1)}%`}
                        </td>
                        <td
                          className={`py-2.5 pl-3 text-right font-medium ${
                            delta > 0.5 ? "text-red-deep" : "text-navy-950"
                          }`}
                        >
                          {delta > 0.5
                            ? `+${num(Math.round(delta))} mm`
                            : `${num(Math.round(delta))} mm`}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-navy-950 font-bold text-navy-950 tabular">
                    <td className="py-2.5 pr-4">Tổng / Hiệu suất</td>
                    <td className="py-2.5 px-3 text-right">
                      {`${num(data.tot.all[0] / 1000, 2)} m · ${num(data.tot.all[1], 1)}%`}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {`${num(data.tot.set[0] / 1000, 2)} m · ${num(data.tot.set[1], 1)}%`}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {`${num(data.tot.free[0] / 1000, 2)} m · ${num(data.tot.free[1], 1)}%`}
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      {`${num(Math.round(data.tot.free[0] - data.tot.all[0]))} mm`}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <p className="text-[14px] text-ink-soft leading-[1.6]">
              {`Điều kiện chạy ${num(jobNames.length)} mã: ${num(how.secs)} giây mỗi lượt, ${num(how.threads)} luồng CPU, ${how.machine}, một lượt cho mỗi luật. Mỗi sơ đồ gồm một bộ của mỗi cỡ ${SIZES.join(", ")}.`}
            </p>
          </div>
        </details>
      </div>
    </section>
  )
}
