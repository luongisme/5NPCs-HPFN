# HPFN: giao diện kế hoạch cắt

Website cho bài chung kết IT Hackathon 2026: nhập đơn hàng theo cỡ, so sánh các phương án cắt, xem sơ đồ giác. Repo này chỉ chứa giao diện. Lõi HPFN nằm ở repo `con-meo-xep-quan`.

Có 5 trang. Xếp sơ đồ, Lịch sử, Kết quả đo, Đơn hàng & tiền vải chạy với `hpfn-web`. Giác sơ đồ (2D, 3D, phương án cắt) đang chạy bằng số liệu ghi sẵn của đơn 228.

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
| `dashboard/src/demo/` | Các lần giác thật của đơn 228, ghi lại để trang Giác sơ đồ phát lại |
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

Mã nằm trọn trong `dashboard/src/features/marker/`: `store.ts` giữ trạng thái và mọi thao tác sửa, `Fabric.tsx` vẽ 2D, `scene.ts` vẽ 3D bằng WebGL2, `layout.ts` và `geometry.ts` kiểm tra chồng lấn, khổ và chiều vải. Độ dài tính bằng mm, vị trí mảnh dùng cùng quy ước `angle`, `tx`, `ty` với API.

Trang này chưa gọi máy chủ. Nút Giác tự động phát lại bản ghi trong `dashboard/src/demo/228-runs.json`; đổi khổ vải, khoảng cách hoặc chiều vải thì xếp tạm vào chỗ trống. Khi nối máy chủ, thay chỗ dùng `recorded` trong `store.ts`.

## Nghiệm thu

Chạy `hpfn-web` ở cổng 8090, rồi trong `dashboard` chạy `npm run e2e`. Playwright dùng Chrome có sẵn trên máy và kiểm lại file JSON xuất ra theo đề: đủ số lượng từng cỡ, đủ mảnh, không biến dạng, đúng chiều, nằm trong khổ. Bài này chưa tự kiểm chồng lấn; phần đó dựa vào máy chủ. `check.ps1` không chạy các bài này.

File `228.json` lấy từ [bộ đề của BTC](https://github.com/miqua2308/dataset-FinalHackathon).
