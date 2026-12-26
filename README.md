# HPFN: giao diện kế hoạch cắt

Website cho bài chung kết IT Hackathon 2026: nhập đơn hàng theo cỡ, so sánh các phương án cắt, xem sơ đồ giác. Repo này chỉ chứa giao diện. Lõi HPFN nằm ở repo `con-meo-xep-quan`.

Có 5 trang. Xếp sơ đồ, Lịch sử, Kết quả đo, Đơn hàng & tiền vải chạy với `hpfn-web`. Giác sơ đồ (danh sách sơ đồ, 2D, 3D, phương án cắt, so sánh và duyệt) đang chạy bằng số liệu ghi sẵn của đơn 228 và V3207-BLUE.

## Chạy

Cần Node 24. Trên Windows, bấm đúp `run.bat`, hoặc:

```powershell
cd dashboard
npm install
npm run dev
```

Mở http://localhost:5173. `.\check.ps1` chạy test, kiểm kiểu và dựng bản chính thức vào `web/`.

## Thư mục

| Đường dẫn | Nội dung |
|---|---|
| `dashboard/` | Mã nguồn website (React, Vite, TypeScript, Tailwind) |
| `dashboard/src/features/` | Mỗi trang một thư mục: `nest`, `marker`, `history`, `measured`, `cost` |
| `dashboard/src/demo/` | Đơn mẫu và các sơ đồ thật đã ghi lại cho trang Giác sơ đồ |
| `dashboard/src/components/` | Thành phần dùng chung |
| `dashboard/src/lib/` | Kiểu dữ liệu, tính toán, định dạng số, kèm test |
| `dashboard/src/styles/tokens.css` | Màu, chữ và kiểu nền, có giao diện sáng và tối |
| `data/sample/` | Đơn 228 và 3 phương án mẫu để thiết kế khi chưa nối lõi |
| `docs/` | Tài liệu và hình minh họa |
| `web/` | Website đã dựng, Git bỏ qua |

## Bản mẫu giao diện

Mở `docs/prototype-2026-12-26/index.html` bằng trình duyệt: bản bấm được của 4 trang (Xếp sơ đồ, Lịch sử, Kết quả đo, Đơn hàng & tiền vải). Sơ đồ đơn 228 là kết quả thật, các số còn lại là minh họa.

`dashboard/src/lib/` có phần đọc đơn (`order.ts`), gọi máy chủ (`api.ts`), hình học mảnh (`geometry.ts`), xuất DXF và PLT (`exportFile.ts`), tên lần chạy (`runs.ts`) và giác một sơ đồ (`single.ts`).

## Nối với máy chủ

Máy chủ là `hpfn-web` của đội, chạy ở cổng 8090. Khi chạy `npm run dev`, các đường dẫn `/api/final` và `/healthz` được chuyển tới `http://127.0.0.1:8090`. Kiểu dữ liệu của API khai ở `dashboard/src/lib/api.ts`, JSON của đề ở `dashboard/src/lib/plan.ts`.

Máy chủ không lưu lịch sử của lệnh `/nest`, nên các lần chạy "Một sơ đồ" nằm trong trình duyệt (`localStorage`, 30 lần gần nhất).

## Trang Giác sơ đồ

Mã nằm trọn trong `dashboard/src/features/marker/`: `store.ts` giữ trạng thái và mọi thao tác sửa, `Fabric.tsx` vẽ 2D, `scene.ts` vẽ 3D bằng WebGL2, `layout.ts` và `geometry.ts` kiểm tra chồng lấn, khổ và chiều vải. `MarkerList.tsx` là danh sách sơ đồ gom theo mã hàng. Độ dài tính bằng mm, vị trí mảnh dùng cùng quy ước `angle`, `tx`, `ty` với API.

| Địa chỉ | Mở |
|---|---|
| `#giac` | Sơ đồ đang làm |
| `#giac/danh-sach` | Danh sách sơ đồ |
| `#giac/m2` | Một sơ đồ |
| `#giac/m2/ca-ma` | Cả mã hàng của sơ đồ đó, có hàng tab để chuyển qua lại |
| `#giac/m2/so-sanh` | So sánh hai bản của sơ đồ, duyệt rồi xuất SVG, CSV, PLT, DXF |

Trang này chưa gọi máy chủ, nên tải lại trang là về trạng thái mẫu. Dữ liệu mẫu nằm ở `dashboard/src/demo/orders.ts`: đơn 228 có bản ghi các lần giác (`228-runs.json`) để nút Giác tự động phát lại, V3207-BLUE chỉ có hai sơ đồ đã giác xong. Sơ đồ không có bản ghi, hoặc đã đổi khổ vải, khoảng cách, chiều vải thì xếp tạm vào chỗ trống. Khi nối máy chủ, thay chỗ dùng `recorded` trong `store.ts`.

Trang so sánh (`Compare.tsx`) chỉ liệt kê các bản đủ chi tiết và còn đúng cài đặt vải. Giá vải nhập ngay ở trang này, dùng chung cho cả mã hàng. Mỗi lần duyệt gắn với một lần chạy: lưu bản chỉnh tay hoặc giác lại thì sơ đồ về "Đã giác" và phải duyệt lại.

## Nghiệm thu

Chạy `hpfn-web` ở cổng 8090, rồi trong `dashboard` chạy `npm run e2e`. Playwright dùng Chrome có sẵn trên máy và kiểm lại file JSON xuất ra theo đề: đủ số lượng từng cỡ, đủ mảnh, không biến dạng, đúng chiều, nằm trong khổ. Bài này chưa tự kiểm chồng lấn; phần đó dựa vào máy chủ. `check.ps1` không chạy các bài này.

File `228.json` lấy từ [bộ đề của BTC](https://github.com/miqua2308/dataset-FinalHackathon). `dashboard/src/demo/V3207-BLUE.json` được dựng lại từ một kết quả mẫu của đội, không phải file gốc của đề.
