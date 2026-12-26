import { ArrowRight } from "lucide-react"
import { DASHBOARD, HAS_DASHBOARD, HERO_JOB, JOBS, MODES, ORDER, data, num, orderSaved } from "../lib/data.ts"
import { LinkButton } from "../components/ActionButton.tsx"
import { MarkerSvg } from "../components/MarkerSvg.tsx"

const CELL_BORDERS = [
  "border-r border-b lg:border-b-0 border-line",
  "border-b lg:border-b-0 lg:border-r border-line",
  "border-r border-line",
  "",
]

export function HeroSection() {
  const job = data.files[HERO_JOB]
  const run = job.r.free
  const jobCount = JOBS.length
  const totalDiagrams = jobCount * MODES.length
  const freeEfficiency = data.tot.free[1]

  const proofItems = [
    { value: num(jobCount), label: "mã hàng đã chạy" },
    { value: `${num(totalDiagrams)}/${num(totalDiagrams)}`, label: "sơ đồ hợp lệ" },
    { value: `${num(freeEfficiency, 1)}%`, label: "hiệu suất vải, luật tự do" },
    { value: `${num(orderSaved, 1)}\u00a0m`, label: `vải bớt được ở đơn ${ORDER}` },
  ]

  return (
    <section id="dau-trang" className="relative bg-white">
      <div className="relative overflow-x-clip hero-surface text-white surface-dark min-h-[540px] lg:min-h-[700px] flex items-center pt-12 pb-24 sm:pt-16 sm:pb-28 lg:pt-14 lg:pb-32">
        {/* PPJ-inspired red S-curve sweep on deep navy background */}
        <svg
          aria-hidden="true"
          className="pointer-events-none select-none hidden lg:block absolute inset-0 w-full h-full"
          viewBox="0 0 1440 700"
          preserveAspectRatio="none"
        >
          <path
            d="M880 0 C800 195 1030 320 900 525 C840 620 740 665 650 700 L1440 700 L1440 0 Z"
            fill="var(--color-red-deep)"
          />
          <path
            d="M880 0 C800 195 1030 320 900 525 C840 620 740 665 650 700"
            fill="none"
            stroke="var(--color-red-brand)"
            strokeWidth="6"
          />
        </svg>
        <svg
          aria-hidden="true"
          className="pointer-events-none select-none lg:hidden absolute inset-x-0 bottom-0 w-full h-[38%]"
          viewBox="0 0 768 240"
          preserveAspectRatio="none"
        >
          <path
            d="M0 90 C220 20 520 150 768 48 L768 240 L0 240 Z"
            fill="var(--color-red-deep)"
          />
          <path
            d="M0 90 C220 20 520 150 768 48"
            fill="none"
            stroke="var(--color-red-brand)"
            strokeWidth="5"
          />
        </svg>

        <div className="hero-layout relative z-10">
          <div className="min-w-0">
            <h1 className="font-head font-bold text-[36px] sm:text-[48px] lg:text-[60px] leading-[1.2] tracking-[-0.01em] text-white">
              Xếp rập quần khít hơn, cắt ít vải hơn
            </h1>
            <span aria-hidden="true" className="section-rule mt-6" />
            <p className="mt-5 text-[17px] lg:text-[18px] leading-[1.6] text-deg0 max-w-md">
              Tải file đơn hàng, HPFN xếp các mảnh lên khổ vải và trả về sơ đồ để đem cắt.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              {HAS_DASHBOARD ? (
                <LinkButton href={DASHBOARD.list} variant="primary">
                  <span>Mở dashboard</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </LinkButton>
              ) : null}
              <LinkButton href="#tu-xep" variant={HAS_DASHBOARD ? "ghost-dark" : "primary"}>
                Tự xếp thử
              </LinkButton>
            </div>
          </div>

          <div className="min-w-0 surface-light">
            <figure className="bg-white border border-line rounded-[5px] shadow-card p-4 sm:p-6 lg:p-7 text-ink w-full max-w-[880px]">
              <figcaption className="flex flex-wrap items-baseline justify-between gap-2 pb-3 mb-4 border-b border-line">
                <span className="font-head font-bold text-[18px] sm:text-[20px] text-navy-950">
                  {`Mã ${HERO_JOB}`}
                </span>
                <span className="text-[14px] sm:text-[15px] text-ink-soft tabular">
                  {`${num(run.p.length)} mảnh · hiệu suất ${num(run.e, 1)}% · luật tự do`}
                </span>
              </figcaption>
              <MarkerSvg
                id="hero-marker"
                shapes={job.s}
                poses={run.p}
                clothWidth={job.W}
                length={run.L}
                showDimensions
                title={`Sơ đồ cắt mã ${HERO_JOB}, luật tự do, dài ${num(Math.round(run.L))} mm, khổ ${num(job.W)} mm, hiệu suất ${num(run.e, 1)}%`}
              />
              <div className="mt-4 flex flex-wrap items-center gap-5 text-[14px] text-ink-soft">
                <span className="inline-flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="inline-block w-3.5 h-3.5 rounded-[2px] bg-deg0 border border-navy-950"
                  />
                  <span>Mảnh 0°</span>
                </span>
                <span className="inline-flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="inline-block w-3.5 h-3.5 rounded-[2px] bg-deg180 border border-navy-950"
                  />
                  <span>Mảnh 180°</span>
                </span>
              </div>
            </figure>
          </div>
        </div>
      </div>

      {/* Overlapping proof strip */}
      <div className="container-site relative z-20 -mt-14 lg:-mt-[68px] surface-light">
        <dl className="bg-white rounded-[5px] border border-line shadow-card grid grid-cols-2 lg:grid-cols-4 overflow-hidden">
          {proofItems.map((item, i) => (
            <div
              key={item.label}
              className={`px-4 py-5 sm:px-6 sm:py-6 flex flex-col justify-center ${CELL_BORDERS[i]}`}
            >
              <dt className="order-2 mt-1.5 text-[14px] leading-[1.4] text-ink-soft">
                {item.label}
              </dt>
              <dd className="order-1 font-head font-bold text-[36px] sm:text-[40px] lg:text-[48px] leading-[1.1] text-navy-950 tabular whitespace-nowrap">
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}
