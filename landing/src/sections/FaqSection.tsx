import { ChevronDown } from "lucide-react"
import { SectionHeading } from "../components/SectionHeading.tsx"

const FAQS = [
  {
    q: "Cần file gì?",
    a: "File JSON tối đa 10 MB, gồm khổ vải, số bộ từng cỡ và đường biên các mảnh. File Excel hoặc CSV chỉ dùng để thay số lượng từng cỡ.",
  },
  {
    q: "Nhập file DXF được không?",
    a: "Chưa. DXF và PLT hiện chỉ là định dạng tải về.",
  },
  {
    q: "Dashboard đang chạy số liệu thật hay mẫu?",
    a: "Các đơn mở sẵn là đơn mẫu của đề, kèm sơ đồ HPFN đã giác trước. Bấm Giác tự động thì máy chủ HPFN chạy thật, với đơn mẫu hay file của bạn đều vậy.",
  },
  {
    q: "Mảnh có bị lật không?",
    a: "Không. Mảnh chỉ nằm 0° hoặc 180°.",
  },
  {
    q: "Chạy mất bao lâu?",
    a: "Tùy bạn. Trang Xếp sơ đồ có sẵn mức 1 phút và 5 phút, hoặc bạn tự nhập từ 1 đến 60 phút. Dừng sớm thì lấy sơ đồ tốt nhất tới lúc đó, nếu đã có.",
  },
  {
    q: "Làm sao biết sơ đồ cắt được?",
    a: "HPFN đọc lại file vừa ghi và kiểm hình dạng, góc xoay, khổ vải, số mảnh và độ chồng.",
  },
  {
    q: "Chạy lại có ra đúng sơ đồ cũ không?",
    a: "Không chắc. Hai lượt có thể dài ngắn khác nhau một chút. Các lần chạy cả đơn ở trang Xếp sơ đồ được lưu để xem lại.",
  },
]

export function FaqSection() {
  return (
    <section id="hoi-dap" className="section-pad bg-white">
      <div className="container-site grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        <div className="lg:col-span-4 min-w-0">
          <SectionHeading
            title="Hỏi đáp"
            lead="Về file đầu vào, cách chạy và cách kiểm tra sơ đồ."
          />
        </div>

        <div className="lg:col-span-8 min-w-0 border-t border-line">
          {FAQS.map((item) => (
            <details
              key={item.q}
              className="hpfn-details border-b border-line"
            >
              <summary className="min-h-[60px] py-5 flex items-center justify-between gap-4 cursor-pointer font-head font-bold text-[18px] leading-[1.3] text-navy-950 hover:opacity-80 transition-opacity duration-200">
                <span>{item.q}</span>
                <ChevronDown
                  className="hpfn-chevron w-5 h-5 text-red-deep shrink-0"
                  aria-hidden="true"
                />
              </summary>
              <div className="pb-5 pr-8 text-[16px] leading-[1.65] text-ink">
                {item.a}
              </div>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}
