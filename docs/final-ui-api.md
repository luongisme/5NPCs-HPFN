# API cho đội giao diện

Ngày 2026-12-26. Mọi đường dẫn API bắt đầu bằng `/api/final`. Độ dài tính bằng mm, trừ chỗ ghi `_m`. Kiểm tra máy chủ bằng `GET /healthz` (văn bản `ok`).

## TL;DR

- Tải đơn, chạy kế hoạch, hỏi tiến độ mỗi giây, rồi lấy chi tiết từng phương án.
- Dữ liệu trả về đã có tọa độ, giao diện chỉ vẽ và gửi lại vị trí người dùng kéo.
- Dùng lại mã đơn và mã kế hoạch sau khi máy chủ khởi động lại. Chỉ đơn đã gửi lập kế hoạch mới được lưu cùng kế hoạch.

## Luồng chính

| Việc | Gọi | Trả về |
| --- | --- | --- |
| Tải đơn | `POST /orders`, thân là file JSON gốc | `order_id`, thông tin đơn, `warnings` |
| Đổi khổ vải hoặc số lượng theo cỡ | `POST /orders/{order_id}/variant` | đơn mới cùng mẫu với `POST /orders` |
| Chạy kế hoạch | `POST /plans` | `plan_id` |
| Xem lịch sử | `GET /plans` | danh sách kế hoạch và thứ hạng |
| Đổi tên, ghim | `PATCH /plans/{plan_id}` | tên và trạng thái ghim đã lưu |
| Mở lại đơn | `GET /plans/{plan_id}/order` | cùng mẫu với `POST /orders` |
| Chạy lại với thiết lập khác | `POST /plans/{plan_id}/rerun` | mã mới và mã kế hoạch gốc |
| Xem tiến độ, gọi mỗi giây | `GET /plans/{plan_id}` | trạng thái và tóm tắt phương án |
| Dừng | `POST /plans/{plan_id}/stop` | trạng thái |
| Chạy tiếp | `POST /plans/{plan_id}/continue` | cùng `plan_id` |
| Chi tiết phương án | `GET /plans/{plan_id}/options/{A,B,C}` | bảng, chỉ tiêu, sơ đồ |
| Xuất kết quả | `GET /plans/{plan_id}/options/{A,B,C}/export` | file JSON của đề |
| Báo cáo in được | `GET /plans/{plan_id}/options/{A,B,C}/report` | trang HTML |
| Giác theo tỷ lệ | `POST /nest`, rồi `GET /nest/{nest_id}` | một sơ đồ |
| Kiểm khi kéo thả | `POST /check` | lỗi và bộ thiếu chi tiết |
| Giác lại phần chưa khóa | `POST /renest`, rồi `GET /nest/{nest_id}` | một sơ đồ mới |
| Lưu sơ đồ đã chỉnh | `PUT /plans/{plan_id}/options/{A,B,C}/markers/{marker_id}` | phương án tính lại |

Lỗi luôn có hai trường như ví dụ dưới đây của `POST /plans/{plan_id}/continue` (409).

```json
{"error":"Kế hoạch đang chạy hoặc đang chờ.","code":"conflict"}
```

Mã đơn, kế hoạch và lượt giác gồm 16 chữ số thập lục phân. Gửi JSON UTF-8, tối đa 10 MiB (413). Dữ liệu sai trả 400, kể cả khi `POST /plans` hoặc `POST /nest` có tên trường không có trong mẫu, không tìm thấy trả 404, xung đột trả 409, quá tải trả 429. Lỗi máy chủ trả 500. Khi tải tệp qua `GET /plans/{plan_id}/options/{A,B,C}/export`, nếu tệp không qua `check_export`, máy chủ trả 500 kèm lý do. Tệp tải xuống là JSON của đề. Báo cáo là HTML A4 độc lập.

Khi báo lỗi liên quan đến một chi tiết, `problem_text` dùng cỡ và mã chi tiết trong đơn, kèm số bộ nếu có. Ví dụ, “Sơ đồ 1: chi tiết XL/BK (bộ 2) chồng lên chi tiết S/R1 (bộ 1)”. Nếu không tra được chi tiết trong đơn, thông báo ghi “chi tiết không xác định” và số bộ.

## Mẫu dữ liệu

Gửi lên `POST /orders` tệp đơn gốc

```json
{"W":1500,"order":{"S":100},"pieces":[{"size":"S","id":"R1","quantity":1,"vertices":[[0,0],[60,0],[60,80],[0,80]]}]}
```

Trả về của `POST /orders`

```json
{"order_id":"0123456789abcdef","width":1500,"table_len":null,
 "order":[{"size":"S","quantity":100}],
 "pieces":[{"size":"S","id":"R1","quantity":1,"vertices":[[0,0],[60,0],[60,80],[0,80]]}],
 "warnings":[]}
```

### Đổi khổ vải hoặc số lượng theo cỡ

Đơn gốc dùng cho ví dụ đổi cỡ, tải bằng `POST /orders`. Cỡ XL có rập dù chưa được đặt.

```json
{"W":1500,"order":{"S":1,"M":1,"L":2},"pieces":[
 {"size":"S","id":"R1","quantity":1,"vertices":[[0,0],[100,0],[100,50],[0,50]]},
 {"size":"M","id":"R1","quantity":1,"vertices":[[0,0],[110,0],[110,60],[0,60]]},
 {"size":"L","id":"R1","quantity":1,"vertices":[[0,0],[124,0],[124,72],[0,72]]},
 {"size":"XL","id":"R1","quantity":1,"vertices":[[0,0],[140,0],[140,86],[0,86]]}]}
```

Gửi lên `POST /orders/{order_id}/variant` với mã đơn gốc. Cần ít nhất một trong hai trường. Bỏ qua hoặc gửi `null` để giữ nguyên giá trị cũ. `width` là khổ vải dương (mm). `order` thay toàn bộ danh sách, cần ít nhất một cỡ, mỗi cỡ xuất hiện một lần với số lượng nguyên dương. Tên trường lạ ở cả hai cấp trả 400 kèm tên trường. Mã đơn không tồn tại trả 404.

```json
{"width":1450,"order":[{"size":"XL","quantity":2},{"size":"XXXL","quantity":1},{"size":"XS","quantity":1}]}
```

Trả về của `POST /orders/{order_id}/variant`

```json
{"order_id":"fedcba9876543210","width":1450.0,"table_len":null,
 "order":[{"size":"XS","quantity":1},{"size":"XL","quantity":2},{"size":"XXXL","quantity":1}],
 "pieces":[
  {"size":"XL","id":"R1","quantity":1,"vertices":[[0.0,0.0],[140.0,0.0],[140.0,86.0],[0.0,86.0]]},
  {"size":"XS","id":"R1","quantity":1,"vertices":[[0.0,0.0],[90.0,0.0],[90.0,40.0],[0.0,40.0]]},
  {"size":"XXXL","id":"R1","quantity":1,"vertices":[[0.0,0.0],[172.0,0.0],[172.0,114.0],[0.0,114.0]]}],
 "warnings":["Cỡ XS được ước tính từ các cỡ trong đơn. Cần rập thật trước khi cắt.",
             "Cỡ XXXL được ước tính từ các cỡ trong đơn. Cần rập thật trước khi cắt."]}
```

Mã mới dùng được với `/nest` và `/plans`. Đơn gốc giữ nguyên. Sau khi khởi động lại, chỉ những đơn có kế hoạch đã lưu mới còn dùng được.

`hpfn_planner::variant` giữ mọi rập thật trong tệp, kể cả cỡ không đặt. Cỡ thiếu rập được ước tính từ hai cỡ thật kề hai phía hoặc hai cỡ gần nhất cùng phía: lấy rập của cỡ gần hơn, kéo theo mức tăng chiều dài và chiều rộng giữa hai cỡ. Với cỡ chữ từ XXS đến XXXL, chỉ được vượt dải tối đa hai bậc. Với cỡ số (tối đa hai chữ số thập phân), giới hạn là hai lần khoảng cách giữa hai cỡ gốc. Nếu đã có 2XL thì dùng đúng tên đó thay cho XXL. Hai cỡ phải khớp mã chi tiết và số lượng, số đỉnh có thể khác. Danh sách `estimated` sai kiểu bị từ chối khi đổi đơn. Mỗi đơn đặt tối đa 100 cỡ. Đổi đơn cũng chỉ nhận tệp có rập của tối đa 100 cỡ.

Tệp đơn mới ghi `"estimated":["XS","XXXL"]` ở cấp ngoài cùng khi có cỡ ước tính. Lần đổi sau bỏ các rập này và tính lại từ rập thật nếu còn đặt. `parse_order` tạo một cảnh báo cho mỗi cỡ ước tính có số lượng dương. Giao diện nhận các cảnh báo qua `warnings`, báo cáo in chúng phía trên hình vẽ.

### Lập kế hoạch

Gửi lên `POST /plans`. Ô nào để `null` thì phần mềm tự đề xuất. `angles` chỉ dùng ở chế độ `free`:

```json
{"order_id":"0123456789abcdef","mode":"free","limits":{"max_plies":null,"max_sets":1,"table_len":10000},
 "angles":[{"size":"S","id":"R1","angle":180}],"max_minutes":15}
```

Trả về của `POST /plans`

```json
{"plan_id":"abcdef0123456789"}
```

Các chế độ là `one`, `set`, `free`. Góc là số 0 hoặc 180. `table_len` trong đơn chỉ gợi ý cho ô nhập. `max_minutes` từ 1 đến 60, mặc định 15 phút tìm kiếm. Số phần tử trong `angles` không được vượt số chi tiết trong đơn. Kế hoạch mới và kế hoạch chạy tiếp dùng chung một hàng đợi, theo thứ tự vào hàng, tối đa 20 kế hoạch chờ.

Gửi lên `POST /plans/{plan_id}/continue` để thêm thời gian tìm kiếm cho kế hoạch `done` hoặc `stopped`. Kế hoạch `failed` phải còn ít nhất một phương án. Nếu đang `running`, `queued` hoặc thất bại mà không còn phương án, máy chủ trả 409. Có thể bỏ thân yêu cầu hoặc gửi `{}` để chạy thêm 15 phút. Chỉ nhận `max_minutes` là số nguyên từ 1 đến 60. Giữ nguyên đơn, chế độ, góc và giới hạn.

```json
{"max_minutes":60}
```

Trả về của `POST /plans/{plan_id}/continue`

```json
{"plan_id":"abcdef0123456789"}
```

Kế hoạch vào cuối hàng. Trong lúc chờ có thể xem các phương án cũ và xuất những phương án hợp lệ. Máy chủ dùng lại thư viện và các phương án đã lưu, kể cả sau khi khởi động lại. Nếu thiếu hoặc hỏng thư viện, máy chủ ghi nhật ký và dùng sơ đồ của các phương án. Khi chạy tiếp, `PlanOptions::checked` tính lại chiều dài từng sơ đồ từ các đỉnh trên vải trước khi so sánh lượng vải. Khi tìm kiếm gặp lỗi, các phương án đã công bố vẫn còn. Nếu có chi tiết quá khổ ngay từ đầu, `Search::resume` vẫn trả lại những sơ đồ đã qua kiểm tra trong thư viện. Nếu ghi đĩa thất bại, kế hoạch vẫn chạy, dừng, sửa và xuất được trong bộ nhớ. `GET /plans/{plan_id}` thêm trường `warning` với lời cảnh báo tiếng Việt cho đến lần ghi thành công tiếp theo. Hãy tải kết quả trước khi tắt máy chủ nếu còn cảnh báo.

Trả về của `POST /plans/{plan_id}/stop`. Kế hoạch đang chờ được rút khỏi hàng. Kế hoạch đang chạy giữ kết quả tốt nhất. Nếu đã kết thúc thì trả trạng thái hiện tại.

```json
{"state":"stopped"}
```

`name` do máy chủ đặt, giao diện hiện đúng chữ này. Phương án B tên là `Ít sơ đồ` khi có ít sơ đồ hơn A hoặc trùng A (`same_as`), còn lại là `Phương án khác`. Engine tìm phương án ít sơ đồ hơn với lượng vải tăng tối đa 0,5 %, không có thì tối đa 3 %.

Trả về của `GET /plans/{plan_id}`. `state` là `queued`, `running`, `done`, `stopped` hoặc `failed`. Kế hoạch có thể chuyển sang `done` trước thời hạn khi không thể rút ngắn thêm bất kỳ sơ đồ nào. `queue_place` đếm từ 1 khi chờ, còn lại là 0. `step` nêu lý do nếu thất bại. `best` là mã phương án dùng ít vải nhất trong số các phương án có `"valid":true`, hoặc `null` nếu không có phương án hợp lệ. Sau khi khởi động lại, kế hoạch chưa kết thúc chuyển thành `stopped`. Ngay khi xếp hàng, `proposed` giữ nguyên giới hạn đã nhập. Giới hạn tự động là `null` khi chưa có phương án A. Nếu chạy lại và kế thừa được phương án A, máy chủ tính ngay các giới hạn tự động từ phương án đó.

Khi khôi phục, `store::read` dùng `measure_length` để đo lại chiều dài từng sơ đồ từ các đỉnh trên vải trước khi kiểm tra và xếp hạng. Máy chủ dùng chiều dài chưa làm tròn để tính lượng vải, bỏ qua chiều dài ghi trong tệp lưu. `Choice::checked_export` gọi `check_export` một lần cho mỗi phương án đọc được và máy chủ dùng lại kết quả khi trả tiến độ.

Nếu tệp xuất không hợp lệ, phương án vẫn có trong danh sách với `"valid":false` và `"edited":false` để người dùng xem và sửa. Tải tệp của phương án này trả 500. Khi chạy tiếp, một kết quả hợp lệ có thể thay thế phương án này ngay cả khi dùng cùng lượng vải.

```json
{"state":"running","queue_place":0,"elapsed_s":42,"step":"Đang giác sơ đồ","best":"A",
 "proposed":{"max_plies":100,"max_sets":1,"table_len":10000},
 "options":[{"key":"A","name":"Tối ưu vải","valid":true,"edited":false,"efficiency":5.3333,"total_m":6.0,"markers":1,"spreads":1},
 {"key":"B","name":"Ít sơ đồ","valid":true,"edited":false,"efficiency":5.3333,"total_m":6.0,"markers":1,"spreads":1,"same_as":"A"},
 {"key":"C","name":"Trừ lùi","reference":true,"valid":true,"edited":false,"efficiency":5.3333,"total_m":6.0,"markers":1,"spreads":1,"same_as":"A"}]}
```

Trả về của `GET /plans/{plan_id}/options/A`:

```json
{"key":"A","name":"Tối ưu vải","mode":"free","width":1500,"edited":false,
 "proposed":{"max_plies":100,"max_sets":1,"table_len":10000},
 "metrics":{"markers":1,"spreads":1,"total_m":6.0,"efficiency":5.3333,"avg_m":0.06,
   "per_size_m":[{"size":"S","m":0.06}],"waste_m":5.68,"minutes":0.7},
 "markers":[{"marker_id":1,"ratio":[{"size":"S","sets":1}],"spreads":[100],"length_m":0.06,"efficiency":5.3333,
   "placements":[{"set_id":1,"size":"S","piece_id":"R1","copy":0,"angle":180,"tx":60,"ty":80,"locked":false}]}]}
```

Mỗi lần đọc, `Snapshot::proposed` dùng `options::proposals` để điền các giới hạn tự động từ phương án A hiện tại. Giới hạn đã nhập luôn được giữ nguyên. Nếu không có A, các giới hạn tự động là `null`, kể cả khi còn B hoặc C. Báo cáo dùng dấu — cho các giá trị này. Khi chưa có phương án nào, yêu cầu báo cáo trả 404. `markers` và `spreads` đếm sơ đồ và bàn trải. `total_m`, `avg_m`, `per_size_m[].m`, `waste_m` lần lượt là tổng mét vải, mét mỗi sản phẩm, mét mỗi sản phẩm theo cỡ và mét hao hụt. `efficiency` tính theo %, `minutes` cộng thời gian các lượt chạy, kể cả thời gian chờ trong hàng, bỏ qua khoảng nghỉ giữa các lượt. `elapsed_s` tính bằng giây.

Cả tóm tắt và chi tiết có `edited` cho biết bản sửa còn hợp lệ. Khi chạy tiếp, `Snapshot::publish` giữ nguyên nội dung và mã của các phương án có `"edited":true`. Nếu A đã sửa và có kết quả ngắn hơn, xem `best` để chọn phương án tiết kiệm nhất trong các phương án hiện có. C có `"reference":true` khi là phương án trừ lùi. Nếu C là phương án thay thế thì tên là “Phương án khác” và không có cờ này. Khi trùng, thêm `"same_as":"A"` hoặc `"same_as":"B"` theo `PlanOption::same_as`. Khi so lại sau khi sửa, `Snapshot::refresh_duplicates` ghép từng dòng đúng một lần theo tỷ lệ, vị trí chi tiết và các bàn trải. Đổi thứ tự dòng vẫn trùng. Phương án chưa tìm được không có trong danh sách. Xem chi tiết trả 404 kèm lý do, ví dụ C thiếu sơ đồ cho chuỗi trừ lùi.

`POST /nest`. Để `ratio` là `null` thì phần mềm chọn hiệu suất cao nhất trong các tỷ lệ khởi đầu. Nếu chỉ định tỷ lệ thì chọn sơ đồ ngắn nhất. Cả hai lệnh giác nhận `seconds` từ 5 đến 300, tối đa hai lượt đồng thời.

```json
{"order_id":"0123456789abcdef","mode":"set","ratio":[{"size":"S","sets":1}],"max_sets":null,"table_len":null,"seconds":60}
```

Trả về của `POST /nest`

```json
{"nest_id":"aabbccdd01234567"}
```

`POST /check` và `POST /renest` gửi cùng kiểu, `renest` thêm `seconds` và cần đủ chi tiết, giữ nguyên vị trí và góc đã khóa. `Search::run` thử tọa độ ban đầu trước, rồi mới thử làm tròn tọa độ chưa khóa nếu chưa có kết quả hợp lệ. Cả hai lần đều phải qua kiểm tra hình học và `export::check_layout`. Ở chế độ `set`, chi tiết đã khóa quyết định hướng của cả bộ. Mỗi bộ không có khóa giữ hướng ban đầu bất kể hạt giống ngẫu nhiên. Nếu gửi `plan_id`, dùng đơn với góc, chế độ và giới hạn của kế hoạch. Khi đó có thể bỏ `order_id` và `mode`, nếu gửi thì phải khớp.

```json
{"order_id":"0123456789abcdef","mode":"free","plan_id":"abcdef0123456789","ratio":[{"size":"S","sets":1}],
 "placements":[{"set_id":1,"size":"S","piece_id":"R1","copy":0,"angle":180,"tx":60,"ty":80,"locked":true}]}
```

Trả về của `POST /check` khi kiểm tra một sơ đồ khác có lỗi

```json
{"ok":false,"length_m":3.60,"efficiency":85.2,
 "problems":[{"kind":"overlap","a":0,"b":3},{"kind":"outside","a":5}],
 "incomplete_sets":[{"set_id":1,"size":"S","missing":["R1"]}]}
```

`a` và `b` đếm từ 0 theo danh sách vừa gửi. `duplicate` chỉ bản lặp, `direction` sai hướng, `set` sai bộ, `surplus` thừa bản, `shape` sai hình. Lỗi chung `too_long`, `too_many_sets` không có chỉ số. `missing` liệt kê từng mã còn thiếu trong bộ. Hiệu suất khi kiểm tra tính theo diện tích các vị trí đã gửi, kể cả bản lặp. Mỗi sơ đồ gửi lên có tối đa 1.500 vị trí và 1.000 bộ. Nếu vượt 1.500 vị trí, máy chủ trả 400. `POST /check` trả tối đa 500 lỗi trong `problems` và thêm `"more_problems":true` nếu còn lỗi. Danh sách `incomplete_sets` vẫn đầy đủ. Bộ đánh số từ 1 theo thứ tự cỡ của đơn, bản sao từ 0.

Trả về của `POST /renest`

```json
{"nest_id":"aabbccdd01234568"}
```

Trả về của `GET /nest/{nest_id}`. Khi `running` hoặc `failed`, `marker` là null. Khi thất bại có thêm `error` và `code`. Sơ đồ riêng chưa có bàn trải.

```json
{"state":"done","elapsed_s":5.1,"marker":{"marker_id":1,"ratio":[{"size":"S","sets":1}],"spreads":[],"length_m":0.06,"efficiency":5.3333,
 "placements":[{"set_id":1,"size":"S","piece_id":"R1","copy":0,"angle":180,"tx":60,"ty":80,"locked":true}]}}
```

Gửi lên `PUT /plans/{plan_id}/options/A/markers/{marker_id}`. Giữ nguyên tỷ lệ và các bàn trải. Khi kế hoạch đang chờ hoặc đang chạy, máy chủ trả 409. Sau khi kiểm tra sơ đồ, máy chủ dùng `check_export` để kiểm tra tệp JSON của toàn bộ phương án đã sửa theo chế độ và giới hạn của kế hoạch. Nếu sơ đồ hoặc tệp xuất không hợp lệ, máy chủ trả 400 kèm lỗi đầu tiên và giữ nguyên phương án cũ trong bộ nhớ và trên đĩa. Khi sửa thành công, phương án có `"valid":true` trong bản tóm tắt. Máy chủ tính lại `proposed` từ phương án A, kể cả khi sửa B hoặc C. Chiều dài bàn tự động bằng chiều dài sơ đồ dài nhất của A làm tròn lên đến bội số của 10 mm. Tiến độ, lịch sử, chi tiết và báo cáo đều dùng A hiện tại, kể cả khi chạy tiếp tìm được phương án khác ngắn hơn. Máy chủ bỏ qua trường `proposed` trong tệp cũ khi khởi động lại.

```json
{"ratio":[{"size":"S","sets":1}],"placements":[{"set_id":1,"size":"S","piece_id":"R1","copy":0,"angle":180,"tx":60,"ty":80,"locked":true}]}
```

Trả về của `PUT /plans/{plan_id}/options/A/markers/{marker_id}`

```json
{"key":"A","name":"Tối ưu vải","mode":"free","width":1500,"edited":true,
 "proposed":{"max_plies":100,"max_sets":1,"table_len":10000},
 "metrics":{"markers":1,"spreads":1,"total_m":6.0,"efficiency":5.3333,"avg_m":0.06,
 "per_size_m":[{"size":"S","m":0.06}],"waste_m":5.68,"minutes":3.2},
 "markers":[{"marker_id":1,"ratio":[{"size":"S","sets":1}],"spreads":[100],"length_m":0.06,"efficiency":5.3333,
 "placements":[{"set_id":1,"size":"S","piece_id":"R1","copy":0,"angle":180,"tx":60,"ty":80,"locked":true}]}]}
```

## Lịch sử và chạy lại

Khi gọi `POST /plans`, có thể thêm `"order_name":"Áo sơ mi.json"` vào mẫu trên. Tên tệp dài 1 đến 120 ký tự sau khi bỏ khoảng trắng hai đầu. Tiêu đề báo cáo hiển thị tên tệp đã mã hóa an toàn cho HTML. Nếu thiếu tên, báo cáo hiển thị `order_key`. Chỉ đặt góc trong `angles` khi chọn `free`, các chế độ khác gửi `[]` hoặc bỏ trường này.

### Danh sách

Trả về của `GET /plans` là một mảng. Ví dụ sau có một kế hoạch đã dừng.

```json
[{"plan_id":"abcdef0123456789","name":"Tự do · tối đa 1 bộ",
  "order_name":"Áo sơ mi.json","order_key":"0c12ab34567890ef",
  "created":"2026-12-26T06:30:00.000000000Z","parent_id":null,"pinned":false,
  "mode":"free","limits":{"max_plies":null,"max_sets":1,"table_len":10000},
  "proposed":{"max_plies":100,"max_sets":1,"table_len":10000},
  "max_minutes":15,"state":"stopped","elapsed_s":42.0,
  "best":"A","efficiency":5.3333,"total_m":6.0,"markers":1,"spreads":1,"rank":1}]
```

- `order_key` tính từ đơn gốc đã phân tích. Tải lại cùng đơn với khoảng trắng hoặc thứ tự trường JSON khác vẫn có cùng khóa. Lọc bằng `GET /plans?order_key=0c12ab34567890ef`.
- `limits` giữ giá trị người dùng nhập, `null` là tự động. `proposed` dùng cùng quy tắc với `GET /plans/{plan_id}`. `best` giống kết quả xem tiến độ. Khi chưa có phương án hợp lệ, `best`, `efficiency`, `total_m`, `markers`, `spreads` và `rank` đều là `null`.
- Mỗi đơn xếp hạng từ 1. Chọn lượng vải nhỏ nhất còn lại, gom các kế hoạch dài hơn tối đa 10 mm vào cùng nhóm rồi xếp theo `elapsed_s`, lượng vải và `plan_id` tăng dần. Lặp lại cho phần còn lại. Ví dụ, 60, 69 và 78 mm mất lần lượt 5, 3 và 1 giây thì thứ tự là 69, 60, 78 mm.
- `sort=rank` là mặc định. Đơn có kế hoạch mới nhất đứng trước, nếu trùng thời điểm thì theo `order_key` tăng dần. Trong mỗi đơn, kế hoạch ghim đứng trước. Mỗi phần xếp theo hạng tăng dần, chưa có hạng ở cuối, rồi theo `plan_id` tăng dần. Ghim không đổi hạng.
- `GET /plans?sort=new` xếp theo thời điểm tạo giảm dần trên tất cả các đơn, nếu trùng thì theo `plan_id` tăng dần. Giá trị `sort` khác trả 400.

### Đổi tên và ghim

Gửi `PATCH /plans/{plan_id}` với ít nhất một trong hai trường, ví dụ `{"name":"Phương án sáng","pinned":true}`. Tên dài 1 đến 80 ký tự sau khi cắt khoảng trắng hai đầu. Gửi `"name":null` để dùng tên tự động theo thiết lập. Trường lạ hoặc sai kiểu trả 400.

Trả về của `PATCH /plans/{plan_id}`

```json
{"plan_id":"abcdef0123456789","name":"Phương án sáng","pinned":true}
```

Có thể đổi tên và ghim khi đang chạy. Máy chủ ghi lần lượt các thay đổi của cùng kế hoạch vào `{plan_id}.meta` riêng, trả 200 sau khi thay tệp thành công. Lỗi ghi trả 500 và giữ giá trị cũ. Nếu tệp này thiếu hoặc hỏng khi mở lại, kế hoạch dùng tên tự động, lấy `created` từ thời điểm sửa tệp `.json` theo UTC, bỏ ghim và đặt `parent_id`, `order_name` thành `null`.

### Mở lại đơn

Trả về của `GET /plans/{plan_id}/order` giống khi tải đơn gốc. Dùng ngay `order_id` để lập kế hoạch, kể cả sau khi khởi động lại máy chủ.

```json
{"order_id":"0123456789abcdef","width":1500,"table_len":null,
 "order":[{"size":"S","quantity":100}],
 "pieces":[{"size":"S","id":"R1","quantity":1,"vertices":[[0,0],[60,0],[60,80],[0,80]]}],
 "warnings":[]}
```

### Chạy lại

Gửi `POST /plans/{plan_id}/rerun` để tạo kế hoạch mới từ đơn gốc, giữ nguyên kế hoạch cũ. Nếu kế hoạch cũ đang chạy hoặc chờ, máy chủ trả 409.

```json
{"mode":"one","limits":{"max_sets":2,"table_len":null},"max_minutes":5,"name":"Một hướng, hai bộ"}
```

Trả về của `POST /plans/{plan_id}/rerun`

```json
{"plan_id":"fedcba9876543210","parent_id":"abcdef0123456789"}
```

- Có thể gửi `{}` hoặc thay riêng `mode`, `limits`, `angles`, `max_minutes`, `name`. Trường bỏ qua giữ giá trị cũ, kể cả từng mục trong `limits`. Ví dụ trên giữ `max_plies`, đặt tối đa 2 bộ và để máy tự chọn chiều dài bàn. Tên tệp được giữ nguyên. Kế hoạch mới chưa ghim.
- Khi chuyển sang `one` hoặc `set`, góc riêng cũ được bỏ. Gửi `angles` có phần tử trong hai chế độ này trả 400, danh sách rỗng thì được. Với `free`, gửi `angles: []` để bỏ các góc đã đặt.
- Máy chủ lưu bản sao thư viện và sơ đồ từ mọi phương án, kể cả bản đã sửa, ngay khi xếp hàng. Nếu thư viện thiếu hoặc hỏng, máy chủ vẫn dùng sơ đồ của các phương án. `Choice::checked_export` kiểm tra lại phương án theo thiết lập mới. `Search::resume` loại sơ đồ sai giới hạn hoặc hướng và tìm kết quả đầu tiên trước khi giác mới. Sau khi khởi động lại, dùng `/continue` trên mã mới để chạy tiếp từ dữ liệu đã lưu.


## Cách vẽ một chi tiết

- Lấy `vertices` gốc của chi tiết theo `size` và `piece_id`.
- Góc 0: điểm trên vải là `(tx + x, ty + y)`. Góc 180: `(tx - x, ty - y)`. Không bao giờ lật.
- Trục x dọc cây vải, trục y ngang khổ, gốc ở góc dưới bên trái. Màn hình có y hướng xuống nên phải đảo y khi vẽ.

## Màn hình phải có

1. Đơn hàng: tải file, số đặt từng cỡ, hình rập, khổ vải chỉ đọc, cảnh báo.
2. Thiết lập: 3 chế độ hướng, 3 giới hạn (tự đề xuất hoặc nhập), góc từng chi tiết ở chế độ tự do.
3. Phương án: tiến độ, nút Dừng, 3 phương án, bảng tác nghiệp cắt, giá trị đề xuất, 8 chỉ tiêu.
4. Sơ đồ: mỗi cỡ một màu, mũi tên hướng, kéo, xoay 180°, khóa, giác lại, báo thiếu chi tiết ngay.
5. Giác theo tỷ lệ: nhập hoặc gợi ý số bộ, hiện chiều dài và hiệu suất.
6. Xuất: file JSON và báo cáo.
