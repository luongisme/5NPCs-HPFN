# HPFN: giao diện kế hoạch cắt

Website cho bài chung kết IT Hackathon 2026: nhập đơn hàng theo cỡ, so sánh các phương án cắt, xem sơ đồ giác. Repo này chỉ chứa giao diện. Lõi HPFN nằm ở repo `con-meo-xep-quan`.

Hiện mới có khung: 3 màn hình trống, kiểu dữ liệu và bộ mẫu.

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
| `dashboard/src/features/` | Mỗi màn hình một thư mục: `order`, `plans`, `marker` |
| `dashboard/src/components/` | Thành phần dùng chung |
| `dashboard/src/lib/` | Kiểu dữ liệu, tính toán, định dạng số, kèm test |
| `dashboard/src/styles/tokens.css` | Màu, chữ và kiểu nền, có giao diện sáng và tối |
| `data/sample/` | Đơn 228 và 3 phương án mẫu để thiết kế khi chưa nối lõi |
| `docs/` | Tài liệu và hình minh họa |
| `web/` | Website đã dựng, Git bỏ qua |

## Nối với lõi

Dữ liệu vào và ra theo đúng JSON của đề, khai ở `dashboard/src/lib/plan.ts`. Khi chạy `npm run dev`, các đường dẫn `/jobs`, `/dataset` và `/healthz` được chuyển tới `hpfn-server` ở `http://127.0.0.1:8080`, như repo `hpfn-team`. Server hiện chưa có API cho kế hoạch cắt.

File `228.json` lấy từ [bộ đề của BTC](https://github.com/miqua2308/dataset-FinalHackathon).
