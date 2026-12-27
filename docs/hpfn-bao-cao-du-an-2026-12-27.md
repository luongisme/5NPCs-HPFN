# Báo cáo dự án HPFN

2026-12-27 · Line · DRAFT

## TL;DR
- HPFN nhận một đơn may, tự ghép cỡ và xếp rập, rồi trả về 3 phương án cắt đã qua bộ kiểm.
- Phương án A đạt trung bình **89,99%** trên 11 đơn, chạy 15 phút mỗi đơn. Riêng 10 đơn chung kết đạt **89,47%**.
- Sản phẩm đang chạy tại https://hpfn.tail0e75a9.ts.net. Mã nguồn nằm ở nhánh `main` trên GitHub.

## Bối cảnh

HPFN là sản phẩm dự thi vòng chung kết IT Hackathon 2026. Đề bài cho một đơn may gồm nhiều cỡ, và yêu cầu kế hoạch cắt tốn ít vải nhất. Báo cáo này tóm tắt sản phẩm, cách làm, kết quả đo và những việc còn lại.

### Nhóm thực hiện

Trường Đại học Quốc tế, ĐHQG-HCM.

| Họ và tên | Mã số sinh viên | Vai trò |
|---|---|---|
| Nguyễn Vũ Thuần | ITDSIU24050 | Nhóm trưởng |
| Dương Gia Lượng | ITDSIU24031 | Thành viên |
| Ngô Đức Anh | ITDSIU24003 | Thành viên |
| Lê Hoàng Phúc | ITDSIU24038 | Thành viên |
| Trần Nam Anh | ITDSIU23030 | Thành viên |

## Bài toán

Xưởng phải trả lời hai câu hỏi cùng lúc:

1. Ghép những cỡ nào với nhau, và trải bao nhiêu lớp vải?
2. Đặt các mảnh rập ở đâu để tốn ít vải nhất?

Hai câu hỏi ảnh hưởng lẫn nhau. Ghép cỡ hợp lý thì mảnh nhỏ lấp được chỗ trống giữa các mảnh lớn. HPFN giải cả hai trong một lần chạy.

Hiệu suất là diện tích các mảnh chia cho diện tích vải đã dùng. Hiệu suất càng cao thì vải thừa càng ít.

## Sản phẩm

| Bước | Người dùng làm được |
|---|---|
| Đơn hàng | Nhập một hoặc nhiều file. Trang tự điền dữ liệu có trong file và chỉ ra chỗ còn thiếu |
| Giác sơ đồ | Chọn chiều vải, số lớp, chiều dài bàn và thời gian chạy. Xem 2D, 3D và sửa từng mảnh |
| So sánh và duyệt | Đặt 3 phương án A, B, C cạnh nhau theo 8 chỉ tiêu |
| Chi phí và lợi nhuận | Tính tiền vải, công cắt và lời lỗ theo giá người dùng nhập |
| Bàn giao | Xuất JSON theo mẫu đề, báo cáo A4, tệp DXF và PLT |
| NPC-Bot | Hỏi bằng tiếng Việt về kết quả, lời lỗ và bước tiếp theo. Mở lại đơn cũ ngay trong khung chat |

### Ba phương án

| Phương án | Mục tiêu |
|---|---|
| A | Ít vải nhất trong các cách máy tìm được |
| B | Ít sơ đồ hơn A, chấp nhận tốn thêm một ít vải |
| C | Ghép theo cách trừ lùi quen dùng trong ngành may, làm mốc so sánh |

## Cách làm

```mermaid
flowchart LR
  A[Đọc đơn] --> B[Ghép cỡ]
  B --> C[Giác sơ đồ]
  C --> D[Ép khít]
  D --> E[Chia lớp]
  E --> F[Bộ kiểm]
  F --> G[Phương án A, B, C]
```

- **Ghép cỡ và chia lớp:** máy liệt kê các cách ghép, rồi dùng quy hoạch nguyên để chọn đúng số lượng đặt với ít vải nhất.
- **Giác sơ đồ:** nhiều luồng cùng tìm cách đặt mảnh. Máy dồn thời gian vào những sơ đồ có thể giảm nhiều vải nhất.
- **Bộ kiểm:** đọc lại file sắp xuất. File có mảnh chồng nhau, thiếu mảnh hoặc sai số lượng thì không tải được.

Lõi giác phát triển từ thư viện mã nguồn mở Sparrow (giấy phép MIT). Đây là thuật toán tìm kiếm, không phải mô hình AI.

### Công nghệ

| Phần | Công nghệ |
|---|---|
| Lõi tính và máy chủ | Rust |
| Trang làm việc và trang giới thiệu | TypeScript, React |
| NPC-Bot | JavaScript, Node 24, mô hình `gpt-6-luna` của OpenAI |

### AI làm gì

AI chỉ đọc câu hỏi và diễn đạt câu trả lời của NPC-Bot. Mọi con số do phần mềm tính. AI không tự chạy kế hoạch: người dùng xem đề xuất rồi mới bấm chạy. File đơn và kết quả không được gửi cho AI.

## Kết quả đo

Điều kiện: chế độ hai chiều, tối đa 80 lớp, bàn 8 m, 15 phút mỗi đơn, 16 luồng, trên máy chủ của trường.

| Đơn | Phương án A | Vải của A | Phương án B | Phương án C |
|---|---:|---:|---:|---:|
| dev3-105-pcs | **95,18%** | 39,40 m | 95,10% | 24,89% |
| Z80252 | **91,55%** | 657,29 m | 91,32% | 89,48% |
| IN51 | **91,39%** | 661,09 m | 91,24% | 87,65% |
| 282626 | **91,33%** | 658,44 m | 89,62% | 91,23% |
| 44720 | **91,30%** | 660,11 m | 91,24% | 85,87% |
| 54304 | **90,58%** | 660,05 m | 90,31% | 86,84% |
| PPJ-QJM-002-100CT | **89,86%** | 666,02 m | 84,03% | 89,53% |
| 232161 | **88,80%** | 674,61 m | 88,53% | 81,25% |
| 228 | **87,25%** | 687,27 m | 87,01% | 84,79% |
| V3207-BLUE | **86,73%** | 692,38 m | 86,56% | 83,74% |
| 9968 | **85,88%** | 760,90 m | 85,56% | 83,08% |
| **Chung 11 đơn** | **89,99%** | **6.817,56 m** | **89,14%** | **80,76%** |
| Riêng 10 đơn chung kết | 89,47% | 6.778,16 m | 88,54% | 86,35% |

- **So với phương án C:** trên 10 đơn chung kết, A dùng ít hơn khoảng **250 m** vải, tức **3,6%**. Đơn 232161 giảm nhiều nhất, khoảng 63 m.
- **Đơn dev3-105-pcs:** đơn này là file luyện tập và chỉ có một cỡ, nên C trải từng bộ một và tốn gần gấp 4 lần vải. Vì vậy mức giảm 250 m không tính đơn này.
- **Đơn 44720:** một sơ đồ một lớp được tách làm hai sau khi đo để vừa bàn 8 m. Bảng ghi số sau khi tách.

### Chạy 5 phút theo chiều vải

Đây là phép đo khác, chạy trên máy của Line. Không so trực tiếp với bảng 15 phút.

| Chiều vải | Số đơn đã đo | Trung bình phương án tốt nhất |
|---|---:|---:|
| Hai chiều | 11 | 89,26% |
| Một chiều theo bó | 11 | 89,16% |
| Một chiều cả sơ đồ | 11 | 86,57% |

Một chiều cả sơ đồ tốn vải nhất, vì mảnh không được xoay để lấp chỗ trống. Đơn 9968 giảm nhiều nhất, còn 77,72%. Tám trong 11 lượt của dòng này chạy bằng dòng lệnh, các lượt khác chạy trên máy chủ web.

## Kiểm tra chất lượng

| Hạng mục | Kết quả |
|---|---|
| Phương án của 33 lần chạy 5 phút | 99/99 hợp lệ theo chương trình kiểm riêng |
| Phương án A, B, C của dev3-105-pcs, 15 phút | 3/3 hợp lệ theo chương trình kiểm riêng |
| Test của trang làm việc | 637/637 đạt |
| Test của trang giới thiệu | 7/7 đạt |
| Test của NPC-Bot | 1099/1099 đạt |
| Chạy thử trên trình duyệt | Đạt ở 3 cỡ màn hình: 390, 1024 và 1440 px |

Lần kiểm này không chạy lại test của lõi Rust.

## Giới hạn hiện tại

- Mỗi đơn chỉ đo một lần cho mỗi điều kiện. Chạy lại có thể lệch vài phần mười điểm.
- Mảnh chỉ xoay 0° hoặc 180°. Chưa hỗ trợ vải lỗi, canh sọc và canh ca rô.
- Sản phẩm chưa có đăng nhập. Ai có link đều xem và sửa được mọi kế hoạch.
- Trang chạy từ máy của Line. Tắt máy hoặc mất mạng thì link ngừng.
- Máy chủ chạy lần lượt từng kế hoạch, tối đa 20 kế hoạch chờ.

## Quyết định và bước tiếp

| Việc | Ai làm | Trạng thái |
|---|---|---|
| Commit phần giao diện đang chạy và đưa lên `main` | Claude làm theo yêu cầu của Line | DONE |
| Chọn `main` làm nhánh mặc định trên GitHub | Chủ repo `luongisme` | OPEN |
| Đổi 89,47% trên 10 đơn thành số 11 đơn trong README, `docs` và NPC-Bot | Line quyết định | OPEN |
| Đưa 8 lần chạy một chiều cả sơ đồ lên trang giới thiệu (đã ghép và test, chưa đưa lên) | Line duyệt | OPEN |

## Nguồn

- Bảng 15 phút: `landing/src/bench.json` (2026-12-27, đã kiểm tra trên máy: tính lại trung bình và tổng). Điều kiện chạy của 10 đơn chung kết lấy từ trang giới thiệu (theo một nguồn, chưa kiểm).
- dev3-105-pcs, 15 phút: job Slurm 2057 trên máy chủ của trường (2026-12-27, đã kiểm tra trên máy).
- Mức giảm so với phương án C: suy ra từ hiệu suất và số mét của A trong bảng 15 phút (2026-12-27, đã kiểm tra trên máy).
- Bảng 5 phút: `landing/src/runs.json` cho 25 lần chạy, và kết quả 8 lần chạy một chiều cả sơ đồ chưa đưa vào file này (2026-12-27, đã kiểm tra trên máy).
- Mức lệch khi chạy lại: báo cáo hiệu suất ngày 2026-12-27, 0,2–0,35 điểm ở đơn 228 và 44720 (theo một nguồn, chưa kiểm).
- Tính năng, cách làm và giới hạn: `docs/hpfn-tong-quan-2026-12-27.md` (2026-12-27, theo một nguồn, chưa kiểm).
- Danh sách nhóm: trang giới thiệu, mục Nhóm (2026-12-27, theo một nguồn, chưa kiểm).
