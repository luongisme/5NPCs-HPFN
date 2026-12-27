# HPFN: kế hoạch cắt và sơ đồ giác

Sản phẩm của đội 5NPCs cho bài chung kết IT Hackathon 2026. Người dùng nhập đơn may theo cỡ. Máy lập 3 phương án cắt để chọn, vẽ sơ đồ giác và xuất kết quả theo mẫu của đề.

10 đơn chung kết đạt hiệu suất trung bình 89,47 % (15 phút mỗi đơn, 16 luồng).

## Dùng thử ngay

- **Nền tảng:** https://hpfn.tail0e75a9.ts.net
- **Trang giới thiệu:** https://hpfn.tail0e75a9.ts.net/gioi-thieu/

Mở bằng trình duyệt, không cần cài đặt hay đăng nhập.

## Chạy nhanh trên Windows

1. Cài [Git](https://git-scm.com), [Node.js 24.2 trở lên](https://nodejs.org), [Rust](https://rustup.rs) và Visual Studio Build Tools với mục **Desktop development with C++**.
2. Clone nhánh `main`:

   ```powershell
   git clone -b main https://github.com/luongisme/5NPCs-HPFN.git
   ```

3. Bấm đúp `run.bat`. Lần đầu mất vài phút để dựng. Trang mở ở http://127.0.0.1:8096.
4. Bấm đúp `stop.bat` để tắt. Kế hoạch đã chạy vẫn còn.

Muốn bật phần chat của NPC-Bot thì chép `ai\.env.example` thành `ai\.env` và điền khóa OpenAI. Không có khóa thì các phần còn lại vẫn chạy đủ.

Gặp lỗi, muốn đổi cổng, mở link công khai hoặc sửa mã thì xem [Cài đặt và chạy](docs/hpfn-cai-dat-va-chay-2026-12-27.md).

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| [Tổng quan dự án](docs/hpfn-tong-quan-2026-12-27.md) | Bài toán, tính năng, các phần của hệ thống, kết quả đo, giới hạn |
| [Cài đặt và chạy](docs/hpfn-cai-dat-va-chay-2026-12-27.md) | Công cụ cần cài, cấu hình, cập nhật, sửa lỗi |
| [Hướng dẫn sử dụng](docs/hpfn-huong-dan-su-dung-2026-12-27.md) | Từ nhập đơn đến xuất kết quả, chỉnh tay, NPC-Bot |
| [Mục lục đầy đủ](docs/README.md) | Gồm cả tài liệu API và hợp đồng kỹ thuật |

## Ba phần của repo

- **Phần tính và máy chủ**, viết bằng Rust. Phần này tính mọi kế hoạch và kiểm mọi file kết quả. Máy giác là thuật toán tìm kiếm, dựa trên thư viện Sparrow.
- **Website**, viết bằng TypeScript và React.
- **NPC-Bot**, một máy chủ Node nhỏ. Bot dùng AI để hiểu câu hỏi, không tự viết ra số liệu.

| Đường dẫn | Nội dung |
|---|---|
| `src/`, `planner/`, `tests/` | Máy giác, lập kế hoạch, máy chủ web và bài thử |
| `vendor/sparrow/` | Thư viện giác Sparrow đã chỉnh, xem [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) |
| `dashboard/` | Mã nguồn website |
| `landing/` | Mã nguồn trang giới thiệu |
| `ai/` | NPC-Bot: máy chủ, bộ kiến thức, bài thử |
| `data/sample/` | Đơn mẫu 228 và 3 phương án |
| `docs/` | Tài liệu |
| `web/`, `target/` | Bản đã dựng và dữ liệu khi chạy, Git bỏ qua |

## Các file chạy

| File | Việc |
|---|---|
| `run.bat` | Cài gói và dựng phần còn thiếu, rồi mở cả sản phẩm |
| `stop.bat` | Tắt phần tính và NPC-Bot |
| `dev.bat` | Mở trang ở chế độ sửa giao diện, http://localhost:5173 |
| `check.ps1` | Chạy bài thử giao diện và dựng hai trang vào `web/` |
| `npc-bot.bat` | Chỉ mở bản đã dựng, không cài và không dựng lại |

File `data/sample/228.json` lấy từ [bộ đề của ban tổ chức](https://github.com/miqua2308/dataset-FinalHackathon).
