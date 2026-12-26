import { ArrowRight } from "lucide-react"
import { DASHBOARD } from "../lib/data.ts"
import { LinkButton } from "../components/ActionButton.tsx"

export function CtaSection() {
  return (
    <section className="section-pad bg-red-deep text-white surface-red">
      <div className="container-site text-center max-w-2xl">
        <h2 className="font-head font-bold uppercase text-[28px] sm:text-[36px] lg:text-[42px] leading-[1.2] text-white">
          Thử với đơn của bạn
        </h2>
        <span aria-hidden="true" className="block w-12 h-[3px] bg-white mx-auto mt-4" />
        <p className="mt-5 text-[17px] lg:text-[18px] leading-[1.6] text-white">
          Tải file JSON đơn hàng, chọn luật chiều vải và nhận sơ đồ cắt đã kiểm tra.
        </p>
        <div className="mt-8 flex justify-center">
          <LinkButton href={DASHBOARD.run} variant="white" className="px-7 text-[16px]">
            <span>Xếp đơn của bạn</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </LinkButton>
        </div>
      </div>
    </section>
  )
}
