import { useMemo, useState } from "react"
import { ORDER, SIZES, data, meters, num, orderSaved, ruleName, type Table } from "../lib/data.ts"
import { SectionHeading } from "../components/SectionHeading.tsx"

const MIN_PRICE = 20000
const MAX_PRICE = 300000
const DEFAULT_PRICE = 100000
const PX_PER_PLY = 0.7
const MIN_BAR_H = 4

function summarizePlanSizes(plan: Table[]) {
  const counts: Record<string, number> = {}
  let totalSets = 0
  for (const [, plies, sets] of plan) {
    for (const [size, cnt] of sets) {
      const add = plies * cnt
      counts[size] = (counts[size] ?? 0) + add
      totalSets += add
    }
  }
  const summary = SIZES.filter((sz) => counts[sz])
    .map((sz) => `${num(counts[sz])} ${sz}`)
    .join(", ")
  return { totalSets, summary }
}

function formatSets(sets: [string, number][]) {
  return sets.map(([sz, cnt]) => `${num(cnt)}\u00a0${sz}`).join(", ")
}

type PlanColumnProps = {
  title: string
  tables: Table[]
  totalMeters: number
  maxTableLenMm: number
  tone: "hpfn" | "baseline"
}

function PlanColumn({ title, tables, totalMeters, maxTableLenMm, tone }: PlanColumnProps) {
  const isHpfn = tone === "hpfn"

  return (
    <div className="min-w-0">
      <div className="pb-4 md:pb-5 border-b border-line">
        <div className="flex flex-col md:flex-row md:items-baseline md:justify-between gap-0.5 md:gap-2">
          <h3 className="font-head font-bold text-[18px] md:text-[20px] lg:text-[22px] leading-[1.25] text-navy-950">
            {title}
          </h3>
          <span className="text-[14px] text-ink-soft tabular">
            {`${num(tables.length)} bàn trải`}
          </span>
        </div>
        <div
          className={`mt-2 font-head font-bold text-[26px] sm:text-[34px] md:text-[40px] lg:text-[48px] leading-[1.1] tabular whitespace-nowrap ${
            isHpfn ? "text-navy-950" : "text-ink-soft"
          }`}
        >
          {`${num(totalMeters, 1)}\u00a0m`}
        </div>
      </div>

      <ul className="mt-5 md:mt-6 space-y-4 md:space-y-5 list-none p-0 m-0">
        {tables.map(([lengthMm, plies, sets], i) => {
          const widthPct = Math.max((lengthMm / maxTableLenMm) * 100, 2)
          const heightPx = Math.max(plies * PX_PER_PLY, MIN_BAR_H)
          return (
            <li key={i} className="min-w-0">
              <div
                aria-hidden="true"
                className={`rounded-[5px] ${isHpfn ? "bg-navy-900" : "bg-deg180"}`}
                style={{ width: `${widthPct}%`, height: `${heightPx}px` }}
              />
              <p className="mt-1.5 md:mt-2 text-[14px] leading-[1.45] text-ink-soft tabular break-words">
                {`${num(plies)} lớp · ${num(lengthMm / 1000, 2)} m · ${formatSets(sets)}`}
              </p>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function OrderCostSection() {
  const [price, setPrice] = useState(DEFAULT_PRICE)
  const planA = data.plans.A
  const planC = data.plans.C
  const metersA = meters(planA)
  const metersC = meters(planC)
  const savedPct = (orderSaved / metersC) * 100
  const moneySavedRounded = Math.round((orderSaved * price) / 1000) * 1000

  const { totalSets, summary } = useMemo(() => summarizePlanSizes(planA), [planA])
  const maxTableLenMm = Math.max(
    ...planA.map(([lengthMm]) => lengthMm),
    ...planC.map(([lengthMm]) => lengthMm),
    1,
  )

  return (
    <section id="don-hang" className="bg-white">
      <div className="container-site pt-[56px] pb-[48px] md:pt-[72px] md:pb-[56px] lg:pt-[112px] lg:pb-[80px]">
        <SectionHeading
          title="Vải thừa tốn bao nhiêu"
          lead={`Đơn ${ORDER} (${num(totalSets)} bộ: ${summary}), chạy ${num(data.how.order.minutes)} phút, luật ${ruleName(data.how.order.mode)}. Bên cạnh là cách trừ lùi để so sánh.`}
        />

        {/* Largest figure: saved length on this order */}
        <div className="mt-10 pb-8 border-b border-line flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-[15px] font-medium text-ink-soft">
              {`Vải bớt được trên đơn ${ORDER}`}
            </div>
            <div className="mt-1 font-head font-bold text-[40px] sm:text-[52px] lg:text-[64px] leading-[1.08] text-red-deep tabular whitespace-nowrap">
              {`${num(orderSaved, 1)}\u00a0m`}
            </div>
          </div>
          <p className="text-[16px] text-ink-soft max-w-md tabular">
            {`Ít hơn cách trừ lùi ${num(savedPct, 1)}%. Trong hình dưới, khối càng dài thì bàn càng dài, càng cao thì càng nhiều lớp vải; hai cột vẽ cùng tỉ lệ.`}
          </p>
        </div>

        {/* Two columns: HPFN chọn vs Trừ lùi */}
        <div className="mt-8 md:mt-10 grid grid-cols-2 gap-4 sm:gap-8 md:gap-10 lg:gap-14">
          <PlanColumn
            title="HPFN chọn"
            tables={planA}
            totalMeters={metersA}
            maxTableLenMm={maxTableLenMm}
            tone="hpfn"
          />
          <PlanColumn
            title="Trừ lùi"
            tables={planC}
            totalMeters={metersC}
            maxTableLenMm={maxTableLenMm}
            tone="baseline"
          />
        </div>
      </div>

      {/* Full-width navy band: price slider on left, rounded money on right */}
      <div className="bg-navy-950 text-white surface-dark py-12 sm:py-16 lg:py-20">
        <div className="container-site grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-6 min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label
                htmlFor="fabric-price"
                className="font-head font-bold text-[18px] text-white"
              >
                Đơn giá vải (đ/m)
              </label>
              <span className="font-head font-bold text-[24px] text-white tabular whitespace-nowrap">
                {`${num(price)} đ/m`}
              </span>
            </div>
            <input
              id="fabric-price"
              type="range"
              className="hpfn-range mt-3"
              min={MIN_PRICE}
              max={MAX_PRICE}
              step={5000}
              value={price}
              onChange={(e) => setPrice(Number(e.target.value))}
              aria-valuetext={`${num(price)} đồng mỗi mét`}
            />
            <div className="flex justify-between text-[14px] text-deg0 tabular">
              <span>{`${num(MIN_PRICE)} đ/m`}</span>
              <span>{`${num(MAX_PRICE)} đ/m`}</span>
            </div>
            <p className="mt-3 text-[14px] text-deg0">
              Giá vải là ví dụ, kéo để nhập giá của bạn.
            </p>
          </div>

          <div className="lg:col-span-6 lg:border-l lg:border-white/15 lg:pl-12 pt-6 lg:pt-0 border-t lg:border-t-0 border-white/15 min-w-0">
            <div className="text-[15px] text-deg0">
              {`Tiền vải bớt được của riêng đơn ${ORDER}`}
            </div>
            <div className="mt-2 font-head font-bold text-[40px] sm:text-[48px] lg:text-[56px] leading-[1.15] text-white tabular">
              <span className="block text-[20px] lg:text-[24px]">khoảng</span>{" "}
              {`${num(moneySavedRounded)}\u00a0đ`}
            </div>
            <p className="mt-3 text-[14px] leading-[1.6] text-deg0 tabular">
              {`Tính theo ${num(orderSaved, 1)} m × ${num(price)} đ/m, làm tròn đến nghìn đồng.`}
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
