import { ArrowRight, Upload } from "lucide-react"
import { DASHBOARD, HAS_DASHBOARD, HERO_JOB, JOBS, SIZES, data, num } from "../lib/data.ts"
import { SectionHeading } from "../components/SectionHeading.tsx"
import { MarkerSvg } from "../components/MarkerSvg.tsx"
import { LinkButton } from "../components/ActionButton.tsx"

/** The best jobs after the one at the top of the page. */
const SHOWCASE_JOBS = JOBS.filter((name) => name !== HERO_JOB).slice(0, 3)

type ShowcaseSectionProps = {
  onSelectJob: (jobName: string) => void
}

export function ShowcaseSection({ onSelectJob }: ShowcaseSectionProps) {
  return (
    <section className="pt-[56px] pb-[56px] md:pt-[72px] md:pb-[72px] lg:pt-[96px] lg:pb-[112px] bg-white">
      <div className="container-site">
        <SectionHeading
          title="Vài sơ đồ HPFN đã xếp"
          lead={`${num(SHOWCASE_JOBS.length)} sơ đồ lấy từ ${num(JOBS.length)} mã hàng đã chạy, theo luật tự do. Mỗi sơ đồ gồm một bộ của mỗi cỡ ${SIZES.join(", ")}.`}
        />

        <div
          role="region"
          aria-label="Các sơ đồ mẫu"
          tabIndex={0}
          className={`mt-8 lg:mt-12 -mx-5 px-5 scroll-px-5 flex flex-nowrap overflow-x-auto snap-x snap-mandatory gap-4 pt-1 pb-12 -mb-8 sm:m-0 sm:mt-10 sm:p-0 sm:overflow-visible sm:grid sm:grid-cols-2 sm:gap-6 ${HAS_DASHBOARD ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}
        >
          {SHOWCASE_JOBS.map((name) => {
            const job = data.files[name]
            const run = job.r.free
            return (
              <article
                key={name}
                className="card-ppj card-ppj-top flex flex-col justify-between p-5 min-w-0 shrink-0 w-[82%] snap-start sm:w-auto sm:shrink"
              >
                <div className="min-w-0">
                  <div className="flex items-baseline justify-between gap-2 pb-3 mb-4 border-b border-line">
                    <h3 className="font-head font-bold text-[20px] lg:text-[22px] leading-[1.25] text-navy-950">
                      {`Mã ${name}`}
                    </h3>
                    <span className="text-[15px] font-bold text-red-deep tabular">
                      {`${num(run.e, 1)}%`}
                    </span>
                  </div>
                  <div className="min-w-0 py-1">
                    <MarkerSvg
                      id={`showcase-${name}`}
                      shapes={job.s}
                      poses={run.p}
                      clothWidth={job.W}
                      length={run.L}
                      title={`Sơ đồ mã ${name}, luật tự do, dài ${num(run.L / 1000, 2)} m, hiệu suất ${num(run.e, 1)}%`}
                    />
                  </div>
                  <dl className="mt-4 pt-3 border-t border-line grid grid-cols-2 gap-x-3 gap-y-1 text-[14px]">
                    <div>
                      <dt className="text-ink-soft">Chiều dài</dt>
                      <dd className="font-medium text-navy-950 tabular">
                        {`${num(run.L / 1000, 2)} m`}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-soft">Số mảnh</dt>
                      <dd className="font-medium text-navy-950 tabular">
                        {`${num(run.p.length)} mảnh`}
                      </dd>
                    </div>
                  </dl>
                </div>

                <a
                  href="#so-do-ma"
                  onClick={() => onSelectJob(name)}
                  className="mt-4 pt-3 border-t border-line inline-flex items-center justify-between min-h-[44px] text-[14px] font-head font-bold text-navy-950 hover:text-red-deep hover:opacity-85 transition-opacity duration-200"
                >
                  <span>Xem trong Kết quả</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </a>
              </article>
            )
          })}

          {HAS_DASHBOARD ? (
            <article className="flex flex-col justify-between p-6 rounded-[5px] border-2 border-dashed border-navy-700/40 bg-mist min-w-0 shrink-0 w-[82%] snap-start sm:w-auto sm:shrink">
              <div>
                <div className="inline-flex items-center justify-center w-11 h-11 rounded-[5px] bg-navy-950 text-white">
                  <Upload className="w-5 h-5" aria-hidden="true" />
                </div>
                <h3 className="mt-5 font-head font-bold text-[20px] lg:text-[22px] leading-[1.25] text-navy-950">
                  Đơn của bạn
                </h3>
                <p className="mt-3 text-[16px] leading-[1.6] text-ink-soft">
                  Tải file JSON gồm khổ vải, số bộ từng cỡ và đường biên các mảnh rập để nhận sơ đồ đã kiểm tra.
                </p>
              </div>
              <div className="mt-6">
                <LinkButton href={DASHBOARD.run} variant="navy" className="w-full">
                  <span>Xếp đơn của bạn</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </LinkButton>
              </div>
            </article>
          ) : null}
        </div>
      </div>
    </section>
  )
}
