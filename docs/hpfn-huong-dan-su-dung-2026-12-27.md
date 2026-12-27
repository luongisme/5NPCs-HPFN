# Hướng dẫn sử dụng HPFN

Ngày 2026-12-27. Dành cho người mở trang để lập kế hoạch cắt. Chưa chạy được sản phẩm thì xem [hpfn-cai-dat-va-chay-2026-12-27.md](hpfn-cai-dat-va-chay-2026-12-27.md).

## TL;DR

- Đi theo 5 bước trên thanh đầu trang: **Đơn hàng**, **Giác sơ đồ**, **So sánh & duyệt**, **Chi phí & lợi nhuận**, **Bàn giao**.
- Muốn xem nhanh thì chọn 1 phút. Muốn ít vải hơn thì chạy lâu hơn, hoặc mở **Lịch sử đơn hàng** ở góc trên và bấm **Chạy tiếp**.
- Kế hoạch được lưu trên máy chủ. Lịch sử đơn và sơ đồ lẻ nằm trong trình duyệt đang dùng.

## Chạy đơn đầu tiên

1. Mở http://127.0.0.1:8096. Trang mở sẵn đơn mẫu **228**.
2. Ở bước **Đơn hàng**, chọn đơn trong ô ở góc trên bên trái. Có sẵn 10 đơn mẫu. Muốn dùng đơn của bạn thì chọn **Tải đơn lên…**, bấm **Nhập file** hoặc kéo file vào trang.
3. Kiểm tra số lượng từng cỡ, khổ vải, chiều vải và giới hạn.
4. Ở thẻ **Thời gian chạy**, chọn số phút cho cả đơn, từ 1 đến 60.
5. Bấm **Lập kế hoạch cắt**. Trang chuyển sang **Giác sơ đồ**, hiện tiến độ và vẽ sơ đồ mỗi khi có kết quả tốt hơn.
6. Chờ hết giờ, hoặc bấm **Dừng, giữ kết quả** sau khi đã có phương án đầu tiên.
7. Mở **So sánh & duyệt**, xem 8 chỉ tiêu của A, B, C rồi bấm **Duyệt phương án**.
8. Mở **Chi phí & lợi nhuận** để xem lời lỗ, rồi **Bàn giao** để lấy bảng cắt và tệp cho xưởng.

### File đơn cần có gì

- File JSON theo mẫu của đề, tối đa 10 MB, có số lượng đặt và rập thật cho các cỡ đã đặt.
- File không có khổ vải thì trang yêu cầu bạn nhập.
- File Excel hoặc CSV chỉ dùng để đổi số lượng từng cỡ của đơn đang mở, không chứa rập.

## Các bước trên trang

| Bước | Dùng để |
|---|---|
| 1. Đơn hàng | Chọn đơn, nhập số lượng hoặc tỉ lệ cỡ, đổi khổ, đặt giới hạn, chạy |
| 2. Giác sơ đồ | Xem máy xếp lúc đang chạy, mở lại lần chạy cũ, xem 2D và 3D, chỉnh tay |
| 3. So sánh & duyệt | So A, B, C theo 8 chỉ tiêu, so với lần chạy khác của cùng đơn, duyệt một phương án |
| 4. Chi phí & lợi nhuận | Tính tiền vải, công và lời lỗ cho lần chạy bạn chọn |
| 5. Bàn giao | Tóm tắt đơn, tác động khi yêu cầu thay đổi, điều rút ra, bảng cắt và tệp cho xưởng |

Các bước 3, 4 và 5 luôn nói về cùng một phương án: bản bạn vừa chọn, nếu không có thì bản đang mở, bản đã duyệt, rồi bản tốt nhất đã lưu. Bản duyệt được nhớ trong trình duyệt.

Các trang khác:

| Địa chỉ | Mở |
|---|---|
| `#giac/danh-sach` | Danh sách đơn hàng và các lần đã chạy |
| `#xep` | Bản gọn dự phòng của bước 1 và 2, không có trên thanh đầu trang |
| `#npc-bot` | NPC-Bot |
| `#lich-su` | Kế hoạch trên máy chủ và sơ đồ lẻ trong trình duyệt |
| `#ket-qua` | Kế hoạch tốt nhất của từng đơn đã chạy trên máy chủ này |
| `/gioi-thieu/` | Trang giới thiệu, có bảng kết quả 10 đơn chung kết |

## Đổi đơn

- **Đổi số lượng:** sửa thẳng ô của từng cỡ. Đặt 0 để không cắt cỡ đó.
- **Nhập theo tỉ lệ:** bấm **Tỉ lệ**, nhập tỉ lệ các cỡ và tổng sản phẩm. Ví dụ 1 : 2 : 1,5 : 3 với 810 sản phẩm thành 108, 216, 162 và 324. Tổng luôn đúng số bạn nhập.
- **Thêm cỡ:** bấm **Thêm cỡ**, rồi nhập số lượng lớn hơn 0. Cỡ chưa có rập được ước tính nếu nằm gần các cỡ đã có, và trang ghi cảnh báo. Đừng cắt thật khi chưa có rập thật.
- **Đổi khổ:** nhập khổ mới bằng cm trong thẻ **Vải**, từ 50 đến 500. Khổ hẹp hơn một mảnh thì khi chạy máy sẽ báo tên mảnh đó.
- **Quay lại:** khi đơn khác với file gốc, trang ghi **Đơn đã đổi**. Nút **Về đơn gốc** trả lại số lượng và khổ vải của file. Các giới hạn và giá giữ nguyên.
- **Góc từng mảnh:** bấm **Đặt góc từng mảnh**. Chỉ có khi chọn chiều vải **Hai chiều**, và chỉ áp dụng khi chạy cả đơn.

## Đặt giới hạn

| Ô | Mức tối đa | Để trống thì |
|---|---|---|
| Số lớp mỗi bàn | 80 lớp | Dùng 80 lớp |
| Dài bàn tối đa | 8 m | Dùng 8 m |
| Bộ tối đa / sơ đồ | Không chặn khi nhập | Máy tự đề xuất |

Sau lần chạy đầu, dưới mỗi ô có dòng **Máy đề xuất** lấy từ lần chạy đó. Bấm **Dùng** để điền vào ô.

Ở trang chính, nhập quá mức tối đa thì trang báo và đưa ô về mức tối đa. Ở trang `#xep`, trang báo lỗi và chờ bạn sửa rồi mới cho chạy.

Dù nhập số bộ lớn, máy chỉ thử tối đa 8 bộ mỗi sơ đồ, hoặc 24 bộ nếu đơn có một cỡ.

## Chỉnh sơ đồ bằng tay

Chỉ chỉnh được ở chế độ **2D**, khi đơn không đang chạy.

1. Mở bước **Giác sơ đồ**, chọn sơ đồ cần sửa.
2. Bấm vào một mảnh rồi kéo. Giữ Shift để chọn nhiều mảnh.
3. Dùng thanh công cụ: **Xoay** 180°, **Áp sát** sang trái, **Khóa** vị trí, **Về khay** để lấy mảnh ra, **Nén** để dồn các mảnh chưa khóa.
4. Trang tô mảnh bị lỗi và báo khi thiếu mảnh.
5. Bấm **Lưu bản chỉnh tay**. Sơ đồ còn lỗi thì không lưu được.

## Xuất kết quả

| Muốn lấy | Vào đâu |
|---|---|
| Phương án đã chọn hoặc đã duyệt | Bước **Bàn giao**, bấm **Kết quả (JSON)**. Mỗi sơ đồ có thêm tệp DXF và PLT |
| Đúng phương án đang xem, ví dụ B | Bước **Giác sơ đồ**, chọn phương án, bấm **Xuất tệp** trong bảng **Các lần chạy** |
| Báo cáo in được | Bấm **Báo cáo cắt**. Báo cáo mở ở tab mới, in hoặc lưu PDF bằng lệnh in của trình duyệt |
| Một sơ đồ lẻ | Bấm **Sơ đồ này (JSON)**. File này không phải file nộp cho cả đơn |

Trước khi gửi file đi, hãy xem lại chữ cái phương án ghi trên trang. Bản chỉnh tay phải lưu trước thì mới có trong file.

## Dùng NPC-Bot

Mở NPC-Bot. Bot nói về đơn và phương án bạn đang xem, và bạn có thể chọn kế hoạch khác hoặc tải đơn mới. Các kiểu câu hay dùng:

| Bạn gõ | Bot làm | Bạn bấm |
|---|---|---|
| “Đổi khổ 145, thêm 60 cỡ XS” | Hiện thẻ thay đổi đơn | **Tạo đơn mới**, rồi **Chạy thử** |
| “Nếu bàn chỉ dài 5 mét thì sao?” | Hiện thẻ thiết lập, sửa được số trên thẻ | **Chạy thử** |
| “Đơn này lời hay lỗ?”, “Vải 85k thì sao?” | Tính theo cùng công thức với trang chi phí | Không cần |
| “Giờ tôi nên làm gì tiếp?” | Nêu tình trạng của đơn và bước tiếp theo | Không cần |
| “Mở trang chi phí” | Tự chuyển sang trang đó | Không cần |
| “Hiệu suất là gì?” | Trả lời ngay | Không cần |

Đọc kỹ thẻ trước khi bấm, vì AI đôi khi hiểu sai câu hỏi. Bot không tự chạy.

Mở **Dữ liệu gửi cho AI** trên trang để xem những gì được gửi đi. Chưa có khóa API thì chỉ phần chat tắt, mục **Hỏi đáp** vẫn dùng được.

## Dữ liệu lưu ở đâu

| Dữ liệu | Nơi lưu | Mất khi |
|---|---|---|
| Kế hoạch, các phương án và bản chỉnh tay của chúng | Máy chủ, thư mục `target\npc-bot\state` | Xóa thư mục đó |
| Lịch sử đơn đã nhập và sơ đồ giác lẻ | Trình duyệt | Xóa dữ liệu trình duyệt |
| Bản chỉnh tay chưa lưu và số trong **Giả định** | Trang đang mở | Có thể mất khi tải lại trang |

Lịch sử trong trình duyệt giữ 30 đơn gần nhất. Trình duyệt khác hoặc máy khác không thấy phần này.

## Khi thấy điều lạ

| Hiện tượng | Lý do và cách xử lý |
|---|---|
| Kế hoạch đứng ở **Đang chờ** | Máy chạy lần lượt từng kế hoạch. Chờ kế hoạch trước xong hoặc dừng nó |
| Không thấy nút **Chạy tiếp** | Kế hoạch chưa có phương án nào. Bấm **Chạy lại** |
| Hiệu suất thấp hơn bảng kết quả | Bảng đo với 15 phút mỗi đơn, 16 luồng. Hãy chạy lâu hơn |
| Trang chi phí báo lỗ | Các số trong **Giả định** là số mẫu. Nhập giá thật của xưởng |
| Hai phương án có cùng số | Máy có thể ra cùng một cách cắt. Trang `#xep` ghi rõ “Giống A” hoặc “Giống B” |
| Thiếu phương án B hoặc C | Máy chưa tìm được cách đó trong thời gian đã cho. Hãy chạy tiếp |
| Không tải được kết quả | Đọc dòng báo ở mục **Xuất và bàn giao**: lưu bản chỉnh trước, tải lại phiên bản mới, hoặc sửa mảnh được tô rồi lưu |
