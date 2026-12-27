# Tổng quan dự án HPFN

Ngày 2026-12-27. Dành cho người mới vào dự án. Cách cài và chạy nằm ở [hpfn-cai-dat-va-chay-2026-12-27.md](hpfn-cai-dat-va-chay-2026-12-27.md).

## TL;DR

- HPFN nhận một đơn may theo cỡ, rồi lập 3 phương án cắt kèm sơ đồ giác và file kết quả theo mẫu của đề.
- Mọi chiều dài, hiệu suất và tọa độ do phần mềm tính. NPC-Bot dùng AI để hiểu câu hỏi, không tự viết ra số.
- 10 đơn chung kết đạt hiệu suất trung bình 89,47 %, với 15 phút mỗi đơn, 16 luồng.

## Bài toán

Xưởng may có một đơn hàng, ví dụ 245 áo cỡ S, 245 cỡ M, 190 cỡ L và 130 cỡ XL. Mỗi áo gồm nhiều mảnh rập. Xưởng phải trả lời hai câu hỏi cùng lúc:

1. **Ghép cỡ nào với nhau, trải bao nhiêu lớp?** Mỗi cách ghép là một sơ đồ. Trải nhiều lớp vải lên nhau rồi cắt một lần thì được nhiều áo.
2. **Đặt các mảnh trên vải ra sao?** Các mảnh phải nằm trong khổ, không chồng nhau, đúng chiều vải, và sơ đồ càng ngắn càng tốt.

Hai câu hỏi ảnh hưởng lẫn nhau: ghép cỡ hợp lý thì các mảnh lấp chỗ trống của nhau tốt hơn. HPFN giải cả hai trong một lần chạy.

### Các từ hay gặp

| Từ | Nghĩa |
|---|---|
| Rập, mảnh | Hình của một chi tiết áo hoặc quần, là một đa giác |
| Bộ | Đủ mọi mảnh của một sản phẩm ở một cỡ |
| Sơ đồ | Cách đặt một nhóm bộ lên khổ vải |
| Lớp, bàn trải | Số tấm vải chồng lên nhau trong một lần trải và cắt |
| Hiệu suất | Diện tích các mảnh chia cho diện tích vải đã dùng, tính bằng % |
| Trừ lùi | Cách ghép cỡ quen dùng trong ngành may: ghép các cỡ còn thiếu, cắt, trừ đi rồi lặp lại |

## Sản phẩm làm được gì

| Nhóm | Người dùng làm được |
|---|---|
| Nhận đơn | Chọn 1 trong 10 đơn mẫu hoặc tải file JSON của đề, đổi khổ vải, nhập số lượng hoặc tỉ lệ cỡ, thêm hoặc bỏ cỡ, quay về đơn gốc |
| Thiết lập | Chọn 1 trong 3 chiều hướng, đặt số lớp, chiều dài bàn, số bộ mỗi sơ đồ, góc từng mảnh ở chế độ hai chiều, thời gian chạy |
| Lập kế hoạch | Xem tiến độ, dừng sớm và giữ kết quả đã có, chạy tiếp, chạy lại với thiết lập khác |
| Xem và sửa | Xem sơ đồ 2D và 3D, kéo, xoay, khóa từng mảnh, nén các mảnh chưa khóa |
| So sánh và duyệt | Xem 8 chỉ tiêu của A, B, C cạnh nhau, so với lần chạy khác của cùng đơn, duyệt một phương án |
| Chi phí | Tính tiền vải, công và lời lỗ theo giá người dùng nhập |
| Bàn giao | Xem tác động khi yêu cầu thay đổi, điều rút ra, bảng cắt và tệp cho xưởng |
| Xuất | File kết quả JSON theo mẫu đề, báo cáo A4 in được, tệp DXF và PLT của từng sơ đồ |
| Hỏi đáp | Hỏi NPC-Bot bằng tiếng Việt về kết quả, lời lỗ và bước tiếp theo, xem trước đề xuất rồi bấm mới chạy |

### Ba phương án

| Phương án | Mục tiêu |
|---|---|
| A | Ít vải nhất trong các cách máy tìm được |
| B | Ưu tiên ít sơ đồ hơn A, chấp nhận dùng thêm một ít vải |
| C | Ghép theo cách trừ lùi, dùng để đối chiếu |

Mỗi phương án có bảng tác nghiệp cắt và 8 chỉ tiêu. Cả 10 đơn chung kết đều ra đủ 3 phương án. Với đơn khác, B hoặc C có thể trùng A, có thể là một cách khác với tên “Phương án khác”, hoặc chưa có nếu máy chưa tìm được.

### Ba chiều hướng

| Trên trang | Nghĩa | Hay dùng cho |
|---|---|---|
| Hai chiều | Mỗi mảnh giữ nguyên hoặc xoay 180° | Vải không phân biệt chiều |
| Một chiều theo bó | Các mảnh của một sản phẩm cùng chiều | Vải cần đồng màu trong một sản phẩm |
| Một chiều cả sơ đồ | Không xoay mảnh nào | Vải có tuyết, như nhung |

## Các phần của hệ thống

```mermaid
flowchart LR
  U[Trình duyệt] --> B[NPC-Bot, cổng 8096]
  B -->|câu hỏi| O[OpenAI]
  B -->|các yêu cầu khác| W[Máy chủ web, cổng 8095]
  W --> S[(Thư mục state)]
  W --> P[Lập kế hoạch]
  P --> N[Máy giác]
  N --> K[Bộ kiểm]
  K --> W
```

| Phần | Thư mục | Ngôn ngữ | Việc |
|---|---|---|---|
| Máy chủ web | `src/web/` | Rust | API `/api/final`, hàng chờ, lưu trữ, báo cáo, phục vụ trang đã dựng |
| Lập kế hoạch | `planner/` | Rust | Đọc đơn, ghép cỡ, chia lớp, chọn 3 phương án, kiểm và xuất file |
| Máy giác | `src/nest.rs`, `src/compact.rs`, `src/pack.rs`, `vendor/sparrow/` | Rust | Đặt mảnh lên vải và ép ngắn sơ đồ |
| Dashboard | `dashboard/` | TypeScript, React | Trang làm việc chính |
| Trang giới thiệu | `landing/` | TypeScript, React | Giới thiệu, kết quả, thành viên nhóm |
| NPC-Bot | `ai/` | JavaScript, Node 24 | Trợ lý tiếng Việt, đồng thời là cửa vào của cả sản phẩm |

Các file còn lại trong `src/` như `solve.rs`, `lattice.rs`, `period/` và `weave.rs` là engine của vòng loại. Máy chủ chung kết không gọi tới chúng.

## Một lần chạy diễn ra thế nào

1. **Đọc đơn.** Máy chủ đọc JSON, dọn các đỉnh thừa và báo đúng chỗ sai, ví dụ thiếu rập của một cỡ.
2. **Có kết quả sớm.** Máy xếp nhanh theo hàng để có một kế hoạch hợp lệ trước, nên dừng sớm vẫn có kết quả để dùng.
3. **Ghép cỡ.** Máy liệt kê các cách ghép bộ trong giới hạn người dùng đặt, tối đa 8 bộ mỗi sơ đồ, hoặc 24 bộ nếu đơn có một cỡ.
4. **Giác.** Nhiều luồng cùng giác các cách ghép. Thời gian được dồn vào những cách có thể giảm nhiều vải nhất.
5. **Ép khít.** Máy dịch các mảnh cùng lúc để rút thêm chiều dài.
6. **Chia lớp.** Quy hoạch nguyên chọn sơ đồ và số lớp sao cho đúng số lượng đặt và ít vải nhất.
7. **Kiểm.** Bộ kiểm đọc lại chính file sắp xuất. Có lỗi thì không cho tải.

Máy giác dựa trên thư viện mã nguồn mở Sparrow, bản đã chỉnh nằm trong `vendor/sparrow/`. Đây là thuật toán tìm kiếm, không phải mô hình AI được huấn luyện. Nguồn và giấy phép ở [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).

### Bộ kiểm bắt những lỗi nào

- Mảnh chồng lên nhau hoặc ra ngoài khổ vải.
- Hình bị đổi, bị lật hoặc sai chiều hướng.
- Thiếu mảnh, thừa mảnh, sai số lượng từng cỡ.
- Vượt số lớp, chiều dài bàn hoặc số bộ đã đặt.

## NPC-Bot dùng AI thế nào

Mô hình ngôn ngữ `gpt-6-luna` của OpenAI làm hai việc. Việc đầu là đọc câu hỏi và xếp nó vào một trong các ý định đã định sẵn. Việc sau là viết câu trả lời, trong đó chỗ nào cần số thì để tên ô trống. Mã thường điền số, kiểm câu chữ, và dùng câu soạn sẵn nếu câu của AI không đạt.

- **Số không đến từ AI.** Số trong yêu cầu được đọc thẳng từ câu của người dùng. Số kết quả lấy từ máy chủ, tiền tính bằng công thức của trang chi phí. Câu trả lời của AI có chữ số thì bị loại.
- **AI không tự chạy.** Bot chỉ đề xuất. Người dùng xem thẻ xem trước rồi bấm nút thì máy mới tính.
- **Dữ liệu gửi đi.** Chỉ gồm câu hỏi, vài lượt trò chuyện trước và thiết lập đang dùng. File đơn và kết quả không được gửi.
- **Có hạn mức chi.** File mẫu đặt tối đa 0,01 USD mỗi câu và 5 USD tổng cộng.
- **Tắt được.** Không có khóa hoặc mất mạng thì chỉ phần chat dừng. Các chủ đề có sẵn và mọi trang khác vẫn chạy.

AI đôi khi hiểu sai câu hỏi. Vì vậy hãy đọc thẻ xem trước trước khi bấm chạy.

## Kết quả đo

Điều kiện: chế độ hai chiều, tối đa 80 lớp và bàn 8 m, 15 phút mỗi đơn, 16 luồng, trên máy chủ của trường.

| Đơn | Hiệu suất A | Vải của A | Hiệu suất B | Hiệu suất C |
|---|---:|---:|---:|---:|
| 228 | 87,25 % | 687,27 m | 87,01 % | 84,79 % |
| 9968 | 85,88 % | 760,90 m | 85,56 % | 83,08 % |
| 44720 | 91,30 % | 660,11 m | 91,24 % | 85,87 % |
| 54304 | 90,58 % | 660,05 m | 90,31 % | 86,84 % |
| 232161 | 88,80 % | 674,61 m | 88,53 % | 81,25 % |
| 282626 | 91,33 % | 658,44 m | 89,62 % | 91,23 % |
| V3207-BLUE | 86,73 % | 692,38 m | 86,56 % | 83,74 % |
| IN51 | 91,39 % | 661,09 m | 91,24 % | 87,65 % |
| PPJ-QJM-002-100CT | 89,86 % | 666,02 m | 84,03 % | 89,53 % |
| Z80252 | 91,55 % | 657,29 m | 91,32 % | 89,48 % |

Trung bình của phương án A là 89,47 % (15 phút mỗi đơn, 16 luồng). Ở đơn 44720, phương án A và B có một sơ đồ một lớp được tách làm hai sau khi đo để vừa bàn. Số trong bảng là số sau khi tách.

Chạy ngắn hơn hoặc trên máy yếu hơn thì hiệu suất có thể thấp hơn. Trang giới thiệu có thêm các lượt chạy 5 phút, ghi riêng với bảng này.

## Giới hạn hiện tại

- Mức tối đa của sản phẩm là 80 lớp và bàn dài 8 m. Nhập cao hơn thì trang báo rõ mức tối đa.
- Mảnh chỉ xoay 0° hoặc 180°, không lật.
- Mỗi đơn dùng một khổ vải hình chữ nhật. Chưa hỗ trợ vải lỗi, canh sọc và canh ca rô.
- Cỡ thêm vào mà chưa có rập được ước tính từ hai cỡ thật, chỉ khi cách cỡ gần nhất không quá hai bậc. Trang luôn cảnh báo. Cần rập thật trước khi cắt.
- Máy chạy lần lượt từng kế hoạch, tối đa 20 kế hoạch chờ.
- Sản phẩm chưa có đăng nhập. Ai mở được trang thì xem và sửa được mọi kế hoạch trên máy chủ đó.

## Đọc tiếp

| Tài liệu | Dành cho |
|---|---|
| [Cài đặt và chạy](hpfn-cai-dat-va-chay-2026-12-27.md) | Người vừa clone repo |
| [Hướng dẫn sử dụng](hpfn-huong-dan-su-dung-2026-12-27.md) | Người dùng trang |
| [API của máy chủ](final-ui-api.md) | Người làm giao diện hoặc nối hệ thống khác |
| [Nối NPC-Bot vào giao diện](ai-ui-api.md) và [hợp đồng của bot](../ai/SPEC.md) | Người sửa NPC-Bot |
| [Hợp đồng của engine](final-contract.md) | Người sửa phần tính |
