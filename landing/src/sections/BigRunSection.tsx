import { data, num } from "../lib/data.ts"
import { SectionHeading } from "../components/SectionHeading.tsx"

export function BigRunSection() {
  const k = data.k
  if (!k) return null

  const maxCount = Math.max(...k.h.map(([, count]) => count), 1)
  const chartW = 720
  const chartH = 220
  const padL = 36
  const padB = 34
  const plotW = chartW - padL - 12
  const plotH = chartH - padB - 16
  const barStep = k.h.length ? plotW / k.h.length : plotW
  const barW = Math.max(barStep - 6, 4)

  return (
    <section id="nghin" className="section-pad bg-white">
      <div className="container-site">
        <SectionHeading
          title={`Kết quả trên ${num(k.n)} file`}
          lead={k.note}
        />

        <dl className="mt-10 grid grid-cols-2 lg:grid-cols-4 border-t border-b border-line py-6 gap-y-6 lg:gap-y-0">
          <div className="pr-4 border-r border-line">
            <dt className="text-[14px] text-ink-soft">Hợp lệ</dt>
            <dd className="mt-1 font-head font-bold text-[40px] lg:text-[48px] leading-[1.1] text-navy-950 tabular whitespace-nowrap">
              {`${num(k.ok)}/${num(k.n)}`}
            </dd>
          </div>
          <div className="pl-4 lg:px-6 lg:border-r border-line">
            <dt className="text-[14px] text-ink-soft">Trung bình</dt>
            <dd className="mt-1 font-head font-bold text-[40px] lg:text-[48px] leading-[1.1] text-navy-950 tabular whitespace-nowrap">
              {`${num(k.avg, 1)}%`}
            </dd>
          </div>
          <div className="pr-4 lg:px-6 border-r border-line">
            <dt className="text-[14px] text-ink-soft">Trung vị</dt>
            <dd className="mt-1 font-head font-bold text-[40px] lg:text-[48px] leading-[1.1] text-navy-950 tabular whitespace-nowrap">
              {`${num(k.med, 1)}%`}
            </dd>
          </div>
          <div className="pl-4 lg:pl-6">
            <dt className="text-[14px] text-ink-soft">Thời gian mỗi file</dt>
            <dd className="mt-1 font-head font-bold text-[40px] lg:text-[48px] leading-[1.1] text-navy-950 tabular whitespace-nowrap">
              {`${num(k.secs)}\u00a0giây`}
            </dd>
          </div>
        </dl>

        <div className="mt-10 min-w-0">
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="block w-full h-auto"
            role="img"
            aria-label={`Phân bố hiệu suất trên ${num(k.n)} file`}
          >
            {k.h.map(([from, count], i) => {
              const h = (count / maxCount) * plotH
              const x = padL + i * barStep + (barStep - barW) / 2
              const y = chartH - padB - h
              return (
                <g key={from}>
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={h}
                    rx={5}
                    fill="var(--color-navy-700)"
                  />
                  <text
                    x={x + barW / 2}
                    y={chartH - 12}
                    textAnchor="middle"
                    fill="var(--color-ink-soft)"
                    fontSize={14}
                  >
                    {`${num(from)}-${num(from + k.w)}`}
                  </text>
                </g>
              )
            })}
          </svg>
        </div>
      </div>
    </section>
  )
}
