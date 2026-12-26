# HPFN: giao diện kế hoạch cắt

Website cho bài chung kết IT Hackathon 2026: nhập đơn hàng theo cỡ, so sánh các phương án cắt, xem sơ đồ giác. Repo này chỉ chứa giao diện. Lõi HPFN nằm ở repo `con-meo-xep-quan`.

Đã có màn giác sơ đồ (bước 2), chạy bằng số liệu ghi sẵn của đơn 228. Bước 1 "Đơn, rập, vải" và bước 3 "So sánh, duyệt" còn trống.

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
| `dashboard/src/features/marker/` | Màn giác sơ đồ. `store.ts` giữ trạng thái và mọi thao tác sửa, `Fabric.tsx` vẽ 2D, `scene.ts` vẽ 3D bằng WebGL2 |
| `dashboard/src/components/` | Thành phần dùng chung |
| `dashboard/src/lib/` | Kiểu dữ liệu, hình học, tính phương án cắt, định dạng số, kèm test. Độ dài tính bằng mm |
| `dashboard/src/demo/` | Các lần giác thật của đơn 228 đã ghi lại để phát lại |
| `dashboard/src/styles/tokens.css` | Màu, chữ và kiểu nền cho Tailwind |
| `data/sample/` | Đơn 228 và 3 phương án mẫu để thiết kế khi chưa nối lõi |
| `docs/` | Tài liệu và hình minh họa |
| `web/` | Website đã dựng, Git bỏ qua |

## Nối với lõi

Màn giác sơ đồ chưa gọi server. Nút Giác tự động phát lại bản ghi trong `dashboard/src/demo/228-runs.json`; đổi khổ vải, khoảng cách hoặc chiều vải thì xếp tạm vào chỗ trống. Khi nối lõi, thay chỗ dùng `recorded` trong `store.ts`.

Dữ liệu vào và ra theo đúng JSON của đề, khai ở `dashboard/src/lib/plan.ts`. Khi chạy `npm run dev`, các đường dẫn `/jobs`, `/dataset` và `/healthz` được chuyển tới `hpfn-server` ở `http://127.0.0.1:8080`, như repo `hpfn-team`. Server hiện chưa có API cho kế hoạch cắt.

File `228.json` lấy từ [bộ đề của BTC](https://github.com/miqua2308/dataset-FinalHackathon).
