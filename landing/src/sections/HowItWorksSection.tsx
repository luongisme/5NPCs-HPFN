import { ArrowRight } from "lucide-react"
import donRapVai from "../assets/don-rap-vai.webp"
import giacSoDo from "../assets/giac-so-do.webp"
import soSanhDuyet from "../assets/so-sanh-duyet.webp"
import chiPhi from "../assets/chi-phi.webp"
import banGiao from "../assets/ban-giao.webp"
import { SectionHeading } from "../components/SectionHeading.tsx"
import { DashboardShot } from "../components/DashboardShot.tsx"

const FLOW_STEPS = [
  {
    title: "Đơn hàng",
    description:
      "Chọn một trong 10 đơn mẫu hoặc nhập file JSON của bạn. Đổi số lượng từng cỡ, nhập theo tỉ lệ, đổi khổ vải và chiều vải. Dashboard kiểm tra rập trước khi chạy.",
    image: donRapVai,
    crop: "step1" as const,
    alt: "Bước 1 trên dashboard: số lượng từng cỡ, các mảnh rập và cài đặt vải của mã 228",
  },
  {
    title: "Giác sơ đồ",
    description:
      "Bấm Lập kế hoạch cắt và xem sơ đồ được xếp dần, dừng sớm khi đã đủ tốt. Muốn đổi mảnh nào thì kéo tay mảnh đó.",
    image: giacSoDo,
    crop: "step2" as const,
    alt: "Bước 2 trên dashboard: sơ đồ của phương án A, danh sách phương án và các thông số",
  },
  {
    title: "So sánh & duyệt",
    description:
      "Ba phương án A, B, C nằm cạnh nhau với 8 chỉ tiêu, chỗ tốt nhất được in đậm. Bạn duyệt một phương án, các bước sau dùng đúng phương án đó.",
    image: soSanhDuyet,
    crop: "step3" as const,
    alt: "Bước 3 trên dashboard: bảng so ba phương án của đơn 228 và nút chọn phương án",
  },
  {
    title: "Chi phí & lợi nhuận",
    description:
      "Nhập giá vải, công và giá bán của xưởng. Trang tính tiền vải, lãi dự kiến và mức chênh so với báo giá cho đúng phương án đã chọn.",
    image: chiPhi,
    crop: "step1" as const,
    alt: "Bước 4 trên dashboard: lãi dự kiến của đơn 228, tiền vải mỗi sản phẩm và các rủi ro về giá",
  },
  {
    title: "Bàn giao",
    description:
      "Một trang kể lại cả đơn: yêu cầu, cách cắt, tác động khi khách đổi yêu cầu, điều nên làm, rồi bảng cắt và tệp để đưa vào chuyền.",
    image: banGiao,
    crop: "step1" as const,
    alt: "Bước 5 trên dashboard: câu kết luận, bốn con số chính và sơ đồ dùng nhiều vải nhất của đơn 228",
  },
]

export function HowItWorksSection() {
  return (
    <section id="cach-lam" className="section-pad bg-mist">
      <div className="container-site">
        <SectionHeading
          title="Từ file đơn tới sơ đồ cắt"
          lead="Bạn làm cả năm bước này trên dashboard."
        />

        <div className="mt-8 md:mt-10 lg:mt-12 rounded-[5px] overflow-hidden shadow-card bg-white divide-y divide-line">
          {FLOW_STEPS.map((item, i) => (
            <article key={item.title} className="grid grid-cols-1 md:grid-cols-2">
              <DashboardShot
                src={item.image}
                width={1400}
                height={1037}
                alt={item.alt}
                crop={item.crop}
                className={`min-w-0 bg-white border-b md:border-b-0 border-line md:flex md:items-center ${
                  i % 2 ? "md:order-2 md:border-l" : "md:border-r"
                }`}
              />

              <div className="min-w-0 bg-white p-6 sm:p-7 md:p-7 lg:p-14 flex flex-col justify-center">
                <span className="font-head font-bold text-[40px] lg:text-[64px] leading-none text-red-deep tabular">
                  {i + 1}
                </span>
                <h3 className="mt-3 lg:mt-4 font-head font-bold text-[20px] lg:text-[22px] leading-[1.25] text-navy-950">
                  {item.title}
                </h3>
                <span aria-hidden="true" className="section-rule mt-3 lg:mt-3.5" />
                <p className="mt-3.5 lg:mt-4 text-[16px] leading-[1.65] text-ink max-w-md">
                  {item.description}
                </p>
              </div>
            </article>
          ))}
        </div>

        <div className="mt-8 md:mt-10 pt-7 border-t border-line flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[16px] text-navy-950">
          <span className="font-head font-bold">Đơn hàng</span>
          <ArrowRight className="w-4 h-4 text-red-deep shrink-0" aria-hidden="true" />
          <span className="font-head font-bold text-red-deep">HPFN</span>
          <ArrowRight className="w-4 h-4 text-red-deep shrink-0" aria-hidden="true" />
          <span className="font-head font-bold">JSON / DXF / PLT / SVG / CSV</span>
        </div>
      </div>
    </section>
  )
}
