import { ArrowRight, Download, History, Timer } from "lucide-react"
import chinhTay from "../assets/chinh-tay.webp"
import danhSach from "../assets/danh-sach-so-do.webp"
import xem3d from "../assets/xem-3d.webp"
import { DASHBOARD, HAS_DASHBOARD } from "../lib/data.ts"
import { SectionHeading } from "../components/SectionHeading.tsx"
import { DashboardShot } from "../components/DashboardShot.tsx"
import { InterlockArt, PlansArt, RulesArt } from "../components/FeatureArt.tsx"

const MAIN_FEATURES = [
  {
    art: InterlockArt,
    title: "Xếp theo đúng hình mảnh",
    body: "Nhận file JSON gồm khổ vải, số bộ và đường biên đa giác của từng mảnh rập, xếp sát theo biên thật thay vì khung bao chữ nhật.",
  },
  {
    art: RulesArt,
    title: "Ba luật chiều vải",
    body: "Dashboard gọi ba luật này là Một chiều cả sơ đồ, Một chiều theo bó và Hai chiều. Chọn theo loại vải của đơn.",
  },
  {
    art: PlansArt,
    title: "So sánh phương án",
    body: "Mỗi phương án ghi số sơ đồ, số bàn, hiệu suất và định mức từng cỡ, nên bạn cân được giữa ít vải và ít khuôn cắt.",
  },
]

const SMALL_FEATURES = [
  {
    icon: Timer,
    title: "Xem khi đang chạy",
    body: "Biểu đồ cho thấy hiệu suất tăng dần theo thời gian. Dừng sớm vẫn giữ được kết quả tốt nhất.",
  },
  {
    icon: Download,
    title: "Duyệt rồi mới xuất",
    body: "Sơ đồ đã duyệt tải được SVG, CSV, PLT và DXF. Sửa hoặc giác lại thì phải duyệt lại.",
  },
  {
    icon: History,
    title: "Lịch sử đơn hàng",
    body: "Giữ 30 đơn gần nhất trong trình duyệt. Mở lại là có ngay số lượng, cài đặt vải và giá.",
  },
]

const SPLITS = [
  {
    image: chinhTay,
    crop: "edit" as const,
    alt: "Màn giác 2D trên dashboard, đang chọn thân sau cỡ L, bên phải là thông số của mảnh",
    title: "Đổi vài mảnh theo thói quen phòng cắt",
    body: "Bấm vào mảnh để xem hướng, khoảng cách tới biên và diện tích, rồi kéo hoặc nhích từng bước. Bạn cũng có thể xoay, áp sát, nhóm, khóa từng mảnh và hoàn tác khi cần. Mảnh chồng nhau hoặc vượt khổ được tô đỏ để bạn sửa.",
  },
  {
    image: xem3d,
    crop: "stack3d" as const,
    alt: "Bàn vải 3D trên dashboard: các lớp vải đã trải của bàn 1, 80 lớp",
    title: "Xem bàn vải trước khi trải",
    body: "Chuyển sang 3D để thấy chồng vải của từng bàn. Kéo thanh số lớp để biết đã trải bao nhiêu mét và được bao nhiêu sản phẩm mỗi cỡ.",
  },
]

const DASHBOARD_LINKS = [
  { href: DASHBOARD.list, label: "Danh sách sơ đồ" },
  { href: DASHBOARD.marker, label: "Giác sơ đồ" },
  { href: DASHBOARD.compare, label: "So sánh, duyệt" },
  { href: DASHBOARD.run, label: "Xếp sơ đồ" },
]

export function FeaturesSection() {
  return (
    <section id="tinh-nang" className="section-pad bg-mist">
      <div className="container-site">
        <SectionHeading
          title="Tính năng"
          lead="Các chức năng dashboard đang có."
        />

        {/* Three main feature cards with real-data drawings */}
        <div className="mt-8 lg:mt-12 grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6">
          {MAIN_FEATURES.map(({ art: Art, title, body }) => (
            <article
              key={title}
              className="card-ppj card-ppj-top p-4 md:p-5 lg:p-6 min-w-0 flex flex-row items-start md:items-center lg:flex-col lg:items-stretch gap-4 md:gap-6 lg:gap-0"
            >
              <div className="w-[104px] md:w-[180px] lg:w-full shrink-0 lg:pb-4 lg:mb-4 lg:border-b lg:border-line min-w-0">
                <Art />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-head font-bold text-[18px] md:text-[20px] lg:text-[22px] leading-[1.25] text-navy-950">
                  {title}
                </h3>
                <p className="mt-1.5 md:mt-2.5 text-[15px] md:text-[16px] leading-[1.55] md:leading-[1.6] text-ink-soft">
                  {body}
                </p>
              </div>
            </article>
          ))}
        </div>

        {/* Three compact items in one row with hairlines and no boxes */}
        <div className="mt-8 md:mt-12 py-6 md:py-8 border-t border-b border-line grid grid-cols-1 md:grid-cols-3 gap-5 md:gap-0">
          {SMALL_FEATURES.map(({ icon: Icon, title, body }, i) => (
            <article
              key={title}
              className={`min-w-0 flex flex-row items-start gap-3.5 md:block ${
                i > 0 ? "md:border-l md:border-line md:pl-8" : ""
              } ${i < SMALL_FEATURES.length - 1 ? "md:pr-8" : ""}`}
            >
              <Icon className="w-5 h-5 text-red-deep shrink-0 mt-0.5 md:mt-0" aria-hidden="true" />
              <div className="min-w-0">
                <h3 className="md:mt-3 font-head font-bold text-[18px] md:text-[20px] leading-[1.25] text-navy-950">
                  {title}
                </h3>
                <p className="mt-1 md:mt-2 text-[15px] leading-[1.55] md:leading-[1.6] text-ink-soft">
                  {body}
                </p>
              </div>
            </article>
          ))}
        </div>

        {/* Flush alternating split blocks */}
        <div className="mt-10 lg:mt-16 rounded-[5px] overflow-hidden shadow-card bg-white divide-y divide-line">
          {SPLITS.map(({ image, crop, alt, title, body }, i) => (
            <div key={title} className="grid grid-cols-1 md:grid-cols-2">
              <DashboardShot
                src={image}
                width={1400}
                height={1037}
                alt={alt}
                crop={crop}
                className={`min-w-0 bg-white md:flex md:items-center ${i % 2 ? "md:order-2" : ""}`}
              />
              <div
                className={`p-6 sm:p-7 md:p-7 lg:p-14 flex flex-col justify-center min-w-0 border-t md:border-t-0 border-line ${
                  i % 2 ? "md:border-r" : "md:border-l"
                }`}
              >
                <h3 className="font-head font-bold text-[20px] md:text-[22px] lg:text-[26px] leading-[1.25] text-navy-950">
                  {title}
                </h3>
                <span aria-hidden="true" className="section-rule mt-3.5 lg:mt-4" />
                <p className="mt-3.5 lg:mt-4 text-[16px] leading-[1.65] text-ink">{body}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Large dashboard image with visible shadow + 4 hairline links */}
        <div className="mt-10 lg:mt-16">
          <DashboardShot
            src={danhSach}
            width={1920}
            height={1200}
            alt="Danh sách sơ đồ trên dashboard: sáu sơ đồ của mã 228 với hình, cỡ ghép, trạng thái, hiệu suất và việc tiếp theo"
            crop="list"
            className="rounded-[5px] shadow-card bg-white"
          />

          {HAS_DASHBOARD ? (
            <>
            <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-2">
              {DASHBOARD_LINKS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="min-h-[48px] py-3 border-b border-line hover:border-navy-950 text-navy-950 hover:opacity-80 font-head font-bold text-[15px] flex items-center justify-between gap-2 transition-opacity duration-200"
                >
                  <span>{item.label}</span>
                  <ArrowRight className="w-4 h-4 shrink-0 text-red-deep" aria-hidden="true" />
                </a>
              ))}
            </div>
            <p className="mt-5 text-[15px] leading-[1.6] text-ink-soft">
              Các đơn mở sẵn là đơn mẫu của đề. Nhập file của bạn ở bước Đơn, rập, vải, hoặc mở trang Xếp sơ đồ để lập kế hoạch cho cả đơn.
            </p>
            </>
          ) : null}
        </div>
      </div>
    </section>
  )
}
