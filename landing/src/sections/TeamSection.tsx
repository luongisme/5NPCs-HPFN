import { SectionHeading } from "../components/SectionHeading.tsx"
import mascot from "../assets/mascot.svg"

const TEAM = [
  { name: "Nguyễn Vũ Thuần", id: "ITDSIU24050", role: "Nhóm trưởng" },
  { name: "Dương Gia Lượng", id: "ITDSIU24031" },
  { name: "Ngô Đức Anh", id: "ITDSIU24003" },
  { name: "Lê Hoàng Phúc", id: "ITDSIU24038" },
  { name: "Trần Nam Anh", id: "ITDSIU23030" },
]

const AI_NOTES = [
  {
    title: "AI dùng ở đâu",
    body: "Chỉ NPC-Bot dùng AI của OpenAI, để hiểu câu bạn gõ và chọn việc cần làm. AI có thể hiểu sai, nên bạn luôn xem lại thiết lập trước khi bấm chạy.",
  },
  {
    title: "Số liệu từ đâu",
    body: "Chiều dài, hiệu suất và vị trí từng mảnh do lõi HPFN tính, không do AI viết ra. Tắt AI thì các phần còn lại vẫn chạy.",
  },
  {
    title: "Dữ liệu gửi đi",
    body: "NPC-Bot gửi cho AI câu bạn gõ, vài câu ngay trước đó và thiết lập hiện tại. Bộ rập, tên file và kết quả giác không được gửi. Đừng gõ thông tin cá nhân vào khung chat.",
  },
  {
    title: "Mã nguồn bên thứ ba",
    body: "Lõi tìm kiếm phát triển từ Sparrow (MIT) và dùng jagua-rs (MPL-2.0). Giấy phép của mọi thư viện được ghi trong file THIRD-PARTY-NOTICES.md của dự án.",
  },
]

export function TeamSection() {
  return (
    <section id="nhom" className="section-pad bg-white border-t border-line">
      <div className="container-site grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        <div className="lg:col-span-5 min-w-0">
          <SectionHeading title="Nhóm thực hiện" lead="Trường Đại học Quốc tế, ĐHQG-HCM" />
          <table className="mt-6 w-full text-left text-[16px] leading-[1.5] text-ink">
            <thead>
              <tr className="border-b border-line text-[14px] text-ink-soft">
                <th scope="col" className="py-2 pr-4 font-medium">Họ và tên</th>
                <th scope="col" className="py-2 font-medium">Mã số sinh viên</th>
              </tr>
            </thead>
            <tbody>
              {TEAM.map(({ name, id, role }) => (
                <tr key={id} className="border-b border-line">
                  <th scope="row" className="py-3 pr-4 font-bold text-navy-950">
                    {name}
                    {role ? <span className="block text-[14px] font-normal text-ink-soft">{role}</span> : null}
                  </th>
                  <td className="py-3 tabular-nums">{id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-7 min-w-0">
          <SectionHeading id="ai" title="AI và dữ liệu" />
          <figure className="mt-6 flex items-center gap-5">
            <img src={mascot} width="120" height="120" loading="lazy" alt="Tí Túi, chiếc túi quần jean đựng mảnh rập, có nhãn HPFN và sợi chỉ đỏ" />
            <figcaption className="text-[16px] leading-[1.6] text-ink">
              <strong className="block font-head text-[17px] text-navy-950">Tí Túi, linh vật của NPC-Bot</strong>
              “Để Tí Túi xếp thử, bớt được tí vải nào hay tí đó.”
            </figcaption>
          </figure>
          <dl className="mt-6 border-t border-line">
            {AI_NOTES.map(({ title, body }) => (
              <div key={title} className="grid gap-1 border-b border-line py-4 sm:grid-cols-[180px_1fr] sm:gap-6">
                <dt className="font-head font-bold text-[17px] text-navy-950">{title}</dt>
                <dd className="text-[16px] leading-[1.6] text-ink">{body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  )
}
