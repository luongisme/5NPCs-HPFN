import { ArrowRight } from "lucide-react"
import donRapVai from "../assets/don-rap-vai.webp"
import giacSoDo from "../assets/giac-so-do.webp"
import soSanhDuyet from "../assets/so-sanh-duyet.webp"
import { SectionHeading } from "../components/SectionHeading.tsx"
import { DashboardShot } from "../components/DashboardShot.tsx"

const FLOW_STEPS = [
  {
    title: "Đơn, rập, vải",
    description:
      "Nhập file JSON của đơn, hoặc file Excel, CSV để thay số lượng từng cỡ. Dashboard kiểm tra rập, rồi bạn chọn khổ vải, giá vải và chiều vải.",
    image: donRapVai,
    crop: "step1" as const,
    alt: "Bước 1 trên dashboard: số lượng từng cỡ, các mảnh rập và cài đặt vải của mã 228",
  },
  {
    title: "Giác sơ đồ",
    description:
      "Bấm Giác tự động và theo dõi hiệu suất tăng dần, dừng sớm khi đã đủ tốt. Muốn đổi mảnh nào thì kéo tay mảnh đó.",
    image: giacSoDo,
    crop: "step2" as const,
    alt: "Bước 2 trên dashboard: sơ đồ đang giác, thanh tiến độ và biểu đồ hiệu suất theo thời gian",
  },
  {
    title: "So sánh, duyệt",
    description:
      "Mỗi lần chạy được lưu kèm chiều vải. Chọn hai lần bất kỳ để so hiệu suất, tổng vải và số sơ đồ, rồi tải kết quả JSON hoặc báo cáo cắt.",
    image: soSanhDuyet,
    crop: "step3" as const,
    alt: "Bước 3 trên dashboard: hai lần chạy của đơn 228 theo hai chiều vải khác nhau, bảng chênh lệch và nút xuất file",
  },
]

export function HowItWorksSection() {
  return (
    <section id="cach-lam" className="section-pad bg-mist">
      <div className="container-site">
        <SectionHeading
          title="Từ file đơn tới sơ đồ cắt"
          lead="Bạn làm cả ba bước này trên dashboard."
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
