# HPFN: kế hoạch cắt và sơ đồ giác

Website cho bài chung kết IT Hackathon 2026. Người dùng nhập đơn hàng theo cỡ, máy lập ít nhất 3 phương án cắt, vẽ sơ đồ giác và xuất kết quả theo mẫu của đề.

Repo gồm ba phần:

- Lõi HPFN và máy chủ `hpfn-web`, viết bằng Rust. Mọi chiều dài, hiệu suất và tọa độ đều do phần này tính.
- Website, viết bằng TypeScript và React.
- NPC-Bot, một máy chủ Node nhỏ. Bot dùng AI để hiểu câu hỏi, không tự viết ra số liệu. Tắt AI thì các phần còn lại vẫn chạy.

## Chạy cả sản phẩm trên Windows

Cần Rust 1.90 trở lên, Rust nightly và Node 24.

1. Dựng lõi, rồi chép file chạy vào `target\npc-bot`:

   ```powershell
   $env:RUSTFLAGS="-C target-cpu=native"
   cargo +nightly build --release --features simd --target x86_64-pc-windows-msvc --bin hpfn-web
   New-Item -ItemType Directory -Force target\npc-bot
   Copy-Item target\x86_64-pc-windows-msvc\release\hpfn-web.exe target\npc-bot\
   ```

   Không có nightly thì dùng `cargo build --release --bin hpfn-web` và chép từ `target\release`. Kết quả vẫn hợp lệ nhưng tìm chậm hơn.

2. Dựng website vào `web/`:

   ```powershell
   npm ci --prefix landing
   npm ci --prefix dashboard
   .\check.ps1
   ```

3. Muốn bật NPC-Bot thì chép `ai\.env.example` thành `ai\.env` rồi điền khóa OpenAI. Git bỏ qua file này.

4. Bấm đúp `npc-bot.bat`. Trang mở ở http://127.0.0.1:8096.

Hai biến môi trường tùy chọn, đặt trước khi chạy:

| Biến | Dùng để |
|---|---|
| `PUBLIC_HOST` | Cho phép đúng một tên miền công khai, ví dụ `may-toi.example.ts.net`. Tên khác bị từ chối. |
| `NPC_BOT_ENV` | Đường dẫn tới file khóa nếu không để ở `ai\.env` |

## Sửa giao diện

Bấm đúp `run.bat`, hoặc chạy `npm run dev` trong `dashboard`, rồi mở http://localhost:5173. Các yêu cầu `/api/final` được chuyển tới `http://127.0.0.1:8090`, còn `/api/ai` tới `http://127.0.0.1:8096`. Đổi hai địa chỉ này bằng `HPFN_SERVER` và `NPC_BOT_URL`.

## Các trang

| Địa chỉ | Mở |
|---|---|
| `/gioi-thieu/` | Trang giới thiệu, thành viên nhóm, cách dùng AI và dữ liệu |
| `#giac` | Giác sơ đồ: đơn hàng, thiết lập, phương án, hình 2D và 3D |
| `#giac/danh-sach` | Danh sách sơ đồ |
| `#xep` | Xếp cả đơn, bản gọn của cùng công việc |
| `#lich-su` | Các kế hoạch đã chạy trên máy chủ |
| `#npc-bot` | NPC-Bot |

## Dữ liệu và giới hạn

- File đầu vào là JSON của đề. Khổ vải lấy từ file và sửa được trên trang.
- Cỡ lấy từ file. Có thể thêm cỡ từ XXS đến XXXL. Cỡ không có rập riêng được phóng hoặc thu từ các cỡ đã có, và luôn ghi là ước tính.
- Số lớp tối đa điền sẵn 80 và chiều dài bàn điền sẵn 8 m, theo thông báo của ban tổ chức. Hai số này là mức trần: nhập cao hơn thì về mức trần, xóa trống cũng vậy. NPC-Bot không đề xuất vượt mức trần.
- Đơn đã tải lên mà chưa chạy kế hoạch sẽ mất khi máy chủ khởi động lại. Kế hoạch đã chạy thì được lưu trong thư mục `state`.

## Thư mục

| Đường dẫn | Nội dung |
|---|---|
| `src/`, `planner/`, `tests/` | Lõi giác, lập kế hoạch, máy chủ web và bài thử |
| `vendor/sparrow/` | Thư viện giác Sparrow đã chỉnh, xem `THIRD-PARTY-NOTICES.md` |
| `dashboard/` | Mã nguồn website |
| `landing/` | Mã nguồn trang giới thiệu |
| `ai/` | NPC-Bot: `server.mjs`, bộ kiến thức, bài thử. Hợp đồng ở `ai/SPEC.md` |
| `docs/` | Tài liệu. API của máy chủ ở `docs/final-ui-api.md` |
| `web/` | Website đã dựng, Git bỏ qua |

## Kiểm tra

```powershell
cargo test --test final_web --test final_plan --test final_nest
cargo test -p hpfn-planner
node --test "ai/tests/*.test.mjs"
.\check.ps1
```

File `data/sample/228.json` lấy từ [bộ đề của ban tổ chức](https://github.com/miqua2308/dataset-FinalHackathon).
