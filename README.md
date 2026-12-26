# HPFN: kế hoạch cắt và sơ đồ giác

Website cho bài chung kết IT Hackathon 2026: nhập đơn hàng theo cỡ, so sánh các phương án cắt, xem sơ đồ giác. Repo gồm lõi tính toán và máy chủ (Rust) cùng giao diện (React).

Giao diện hiện mới có khung: 3 màn hình trống, kiểu dữ liệu và bộ mẫu. Lõi và máy chủ đã chạy được.

## Chạy máy chủ

Cần Rust 1.90 trở lên. Bản tính nhanh cần thêm Rust nightly:

```powershell
$env:RUSTFLAGS="-C target-cpu=native"
cargo +nightly build --release --features simd --target x86_64-pc-windows-msvc --bin hpfn-web
.\target\x86_64-pc-windows-msvc\release\hpfn-web.exe --state target/final-state
```

Không có nightly thì dùng `cargo run --release --bin hpfn-web`, kết quả vẫn hợp lệ nhưng tìm chậm hơn. Máy chủ mở tại http://127.0.0.1:8090.

Chạy thử lõi: `cargo test --test final_web --test final_plan --test final_nest` và `cargo test -p hpfn-planner`.

## Chạy giao diện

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
| `src/` | Lõi giác và máy chủ web (`src/web/`, `src/bin/hpfn-web.rs`) |
| `planner/` | Lập kế hoạch: ghép cỡ, chia lớp, chọn phương án, kiểm lỗi |
| `vendor/sparrow/` | Thư viện giác Sparrow đã chỉnh, xem `THIRD-PARTY-NOTICES.md` |
| `tests/` | Bài thử của lõi và máy chủ |
| `web-final/` | Trang tạm của máy chủ khi giao diện chưa xong |
| `dashboard/` | Mã nguồn website (React, Vite, TypeScript, Tailwind) |
| `dashboard/src/features/` | Mỗi màn hình một thư mục: `order`, `plans`, `marker` |
| `dashboard/src/components/` | Thành phần dùng chung |
| `dashboard/src/lib/` | Kiểu dữ liệu, tính toán, định dạng số, kèm test |
| `dashboard/src/styles/tokens.css` | Màu, chữ và kiểu nền, có giao diện sáng và tối |
| `data/sample/` | Đơn 228 và 3 phương án mẫu để thiết kế khi chưa nối lõi |
| `docs/` | Tài liệu và hình minh họa |
| `web/` | Website đã dựng, Git bỏ qua |

## Nối với lõi

Dữ liệu vào và ra theo đúng JSON của đề, khai ở `dashboard/src/lib/plan.ts`. Khi chạy `npm run dev`, các đường dẫn `/api/final` và `/healthz` được chuyển tới `hpfn-web` ở `http://127.0.0.1:8090`. Cách gọi API: `docs/final-ui-api.md`. Kiểu dữ liệu của lõi: `docs/final-contract.md`.

Tên cỡ lấy từ file đơn. Đề có thể dùng cỡ khác S, M, L, XL.

File `228.json` lấy từ [bộ đề của BTC](https://github.com/miqua2308/dataset-FinalHackathon).
