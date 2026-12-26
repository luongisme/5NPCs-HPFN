# Cài đặt và chạy HPFN

Ngày 2026-12-27. Dành cho người vừa clone repo. Các lệnh dùng PowerShell trên Windows 10 hoặc 11, bản 64 bit.

## TL;DR

- Cài Git, Node 24.2 trở lên, Rust và Visual Studio Build Tools, clone nhánh `release`, rồi bấm đúp `run.bat`.
- Lần đầu máy tự cài gói và dựng phần mềm, mất vài phút. Các lần sau mở gần như ngay.
- Bấm đúp `stop.bat` để tắt. Kế hoạch đã chạy vẫn còn.

## 1. Cài công cụ

| Công cụ | Phiên bản | Tải ở | Cần để |
|---|---|---|---|
| Git | Bất kỳ | https://git-scm.com | Clone repo |
| Node.js | 24.2 trở lên | https://nodejs.org | Dựng trang và chạy NPC-Bot |
| Rust | 1.90 trở lên | https://rustup.rs | Dựng phần tính |
| Visual Studio Build Tools | 2022 trở lên | https://visualstudio.microsoft.com/downloads | Rust cần để liên kết file chạy |

Khi cài Build Tools, đánh dấu mục **Desktop development with C++**. Bộ cài của Rust cũng tự hỏi cài phần này nếu máy chưa có.

Nên cài thêm Rust nightly để máy giác chạy nhanh hơn:

```powershell
rustup toolchain install nightly
```

Không có nightly thì `run.bat` tự dựng bản thường. Kết quả vẫn hợp lệ nhưng tìm chậm hơn.

Cài xong hãy mở cửa sổ PowerShell mới rồi kiểm tra:

```powershell
git --version
node --version
cargo --version
```

## 2. Clone và chạy

```powershell
git clone -b release https://github.com/luongisme/5NPCs-HPFN.git
cd 5NPCs-HPFN
.\run.bat
```

Có thể bấm đúp `run.bat` trong thư mục thay cho dòng cuối. Trang tự mở ở http://127.0.0.1:8096.

`run.bat` làm các việc sau, việc nào xong rồi thì bỏ qua:

1. Kiểm tra phiên bản Node, và Rust khi cần dựng phần tính. Thiếu thì dừng và báo tên công cụ cần cài.
2. Dựng phần tính `hpfn-web.exe` vào `target\npc-bot\`.
3. Cài gói npm cho `dashboard` và `landing`, rồi dựng trang vào `web\`.
4. Mở hai chương trình trong hai cửa sổ thu nhỏ: `HPFN engine` ở cổng 8095 và `NPC-Bot` ở cổng 8096.
5. Mở trình duyệt.

Lần đầu cần mạng để tải gói và khoảng 1 GB trống. Sau đó sản phẩm chạy được khi không có mạng, trừ phần chat của NPC-Bot.

### Tắt

Bấm đúp `stop.bat`. File này tắt `hpfn-web.exe` ở cổng 8095 và NPC-Bot ở cổng 8096. Chương trình khác đang giữ hai cổng đó thì được để yên. Kế hoạch đang chạy dở giữ các phương án đã có và chuyển sang trạng thái đã dừng. Lần sau, mở **Lịch sử đơn hàng** ở góc trên và bấm **Chạy tiếp** để tìm tiếp.

### Cập nhật bản mới

```powershell
.\stop.bat
git pull
.\run.bat
```

`run.bat` thấy mã nguồn mới hơn bản đã dựng thì tự dựng lại phần đó. Phải tắt trước, vì Windows khóa file `.exe` đang chạy.

## 3. Bật NPC-Bot

Bỏ qua phần này thì mọi trang vẫn chạy, chỉ phần chat tắt.

1. Chép file mẫu:

   ```powershell
   Copy-Item ai\.env.example ai\.env
   ```

   Đã có `ai\.env` từ trước thì bỏ qua bước này, vì lệnh chép đè lên khóa cũ.

2. Mở `ai\.env`, điền khóa OpenAI vào sau `OPENAI_API_KEY=`.
3. Chạy `stop.bat` rồi `run.bat`.

Git bỏ qua `ai\.env`. Không gửi file này cho ai và không dán khóa vào mã nguồn.

| Biến trong `ai\.env` | Ý nghĩa | Mặc định |
|---|---|---|
| `OPENAI_API_KEY` | Khóa OpenAI | Trống, chat tắt |
| `OPENAI_MODEL` | Mô hình. Hiện chỉ `gpt-6-luna` có giá trong mã nên chỉ mô hình này chạy | `gpt-6-luna` |
| `AI_MAX_USD_PER_QUESTION` | Mức chi tối đa mỗi câu, tính bằng USD | `0.01` |
| `AI_MAX_USD_TOTAL` | Mức chi tối đa tổng cộng, tính bằng USD | `5` |
| `PUBLIC_HOST` | Tên miền công khai được phép vào, xem mục 5 | Trống |

Bot tự đếm số tiền đã dùng trong `ai\logs\spend.json`. Con số này có thể cao hơn hóa đơn thật một chút, vì bot tính mức cao nhất khi không biết chi phí của một lượt. `run.bat` tự đặt `AI_PORT` và `ENGINE_URL`, nên hai dòng này trong file chỉ có tác dụng khi chạy bằng tay như mục 9.

## 4. Đổi cổng

Đặt biến trước khi chạy, trong cùng cửa sổ PowerShell. `stop.bat` cũng cần đúng hai biến này.

```powershell
$env:HPFN_PORT = '9096'
$env:HPFN_ENGINE_PORT = '9095'
.\run.bat
```

| Biến | Ý nghĩa | Mặc định |
|---|---|---|
| `HPFN_PORT` | Cổng của trang | `8096` |
| `HPFN_ENGINE_PORT` | Cổng của phần tính | `8095` |
| `NPC_BOT_ENV` | Đường dẫn đầy đủ tới file khóa, nếu không để ở `ai\.env` | `ai\.env` |

Muốn mở mà không bật trình duyệt thì dùng `.\run.bat -NoBrowser`.

## 5. Cho người khác vào qua mạng

Hai chương trình chỉ nghe trên máy của bạn. Muốn có link công khai, có thể dùng Tailscale Funnel. Máy phải cài Tailscale, đăng nhập và được bật Funnel.

1. Đặt `PUBLIC_HOST` thành tên máy của bạn, ví dụ `PUBLIC_HOST=may-toi.example.ts.net` trong `ai\.env`.
2. Chạy `stop.bat`, `run.bat`, rồi:

   ```powershell
   tailscale funnel --bg 8096
   tailscale funnel status
   ```

3. Tắt link khi dùng xong:

   ```powershell
   tailscale funnel --https=443 off
   ```

Sản phẩm chưa có đăng nhập. Ai có link đều tạo, xem, sửa được kế hoạch và dùng hạn mức AI của bạn. Chỉ mở khi cần, và giữ máy không ngủ.

## 6. Sửa mã nguồn

### Giao diện

1. Chạy `run.bat` để có phần tính và NPC-Bot.
2. Bấm đúp `dev.bat`. Trang mở ở http://localhost:5173, hoặc cổng kế tiếp nếu cổng này bận, và tự cập nhật khi bạn lưu file.

| Biến | Ý nghĩa | Mặc định của `dev.bat` |
|---|---|---|
| `HPFN_SERVER` | Phần tính mà trang gọi | `http://127.0.0.1:8095` |
| `NPC_BOT_URL` | NPC-Bot mà trang gọi | `http://127.0.0.1:8096` |

Đã đổi cổng ở mục 4 thì đặt hai biến này theo cổng mới, rồi gọi `.\dev.bat` trong cùng cửa sổ.

Mã của dashboard ở `dashboard/src`, trang giới thiệu ở `landing/src`. Sau khi `git pull`, chạy `npm ci` trong hai thư mục này nếu gói thay đổi. Sửa xong thì thử và dựng cả hai trang vào `web\`:

```powershell
powershell -ExecutionPolicy Bypass -File .\check.ps1
```

### Phần tính

Mã ở `src/` và `planner/`. Tắt bằng `stop.bat`, sửa, rồi chạy `run.bat` để dựng lại. Muốn chạy đơn mẫu mà không cần trang:

```powershell
cargo run --release --bin hpfn-final -- plan data/sample/228.json --mode free --max-plies 80 --table 8000 --seconds 60 --out target/vi-du
```

### Chạy các bài thử

```powershell
cargo test --test final_web --test final_plan --test final_nest
cargo test -p hpfn-planner
node --test "ai/tests/*.test.mjs"
powershell -ExecutionPolicy Bypass -File .\check.ps1
```

## 7. Dữ liệu trên máy

| Thư mục hoặc file | Nội dung | Xóa được không |
|---|---|---|
| `target\npc-bot\state` | Kế hoạch đã chạy | Xóa thì mất hết kế hoạch |
| `web` | Trang đã dựng | Được, `run.bat` dựng lại |
| `dashboard\node_modules`, `landing\node_modules` | Gói npm | Được, `run.bat` cài lại khi cần dựng trang |
| `ai\.env` | Khóa của bạn | Xóa thì chat tắt |
| `ai\logs\spend.json` | Số tiền AI đã dùng | Tắt NPC-Bot rồi xóa thì đếm lại từ 0 |

Lệnh `cargo clean` xóa cả thư mục `target`, gồm cả kế hoạch đã chạy. Hãy chép `target\npc-bot\state` ra chỗ khác trước khi dùng lệnh này.

## 8. Khi gặp lỗi

| Thông báo hoặc hiện tượng | Cách xử lý |
|---|---|
| `Node 24.2 or later required` | Cài Node 24, mở cửa sổ mới rồi chạy lại |
| `Engine needs cargo and rustc 1.90 or later` | Cài Rust, hoặc chạy `rustup update` |
| `linker link.exe not found` | Cài Build Tools với mục Desktop development with C++ |
| `Site step failed` | Xem dòng lỗi npm ngay phía trên. Hay gặp nhất là mất mạng khi tải gói |
| `The product is already running` | Sản phẩm đang chạy. `run.bat` chỉ mở lại trang, không dựng bản mới |
| `did not start. Look at its window` | Mở cửa sổ thu nhỏ có tên tương ứng để đọc lỗi |
| `Leaving ... alone` khi tắt | Cổng đang do chương trình khác giữ. Tắt chương trình đó hoặc đổi cổng ở mục 4 |
| `does not answer as HPFN` | Chương trình khác đang giữ một trong hai cổng. Tắt nó, hoặc đổi cổng ở mục 4 |
| Trang báo `403` khi vào bằng tên miền | `PUBLIC_HOST` chưa đúng tên đang dùng. Sửa rồi tắt và mở lại |
| NPC-Bot báo chưa cấu hình khóa | Làm mục 3 rồi tắt và mở lại |
| Máy rất chậm khi đang chạy đơn | Phần tính dùng mọi luồng trừ một. Hãy chờ xong hoặc bấm **Dừng, giữ kết quả** |

## 9. Chạy bằng tay, không dùng file .bat

Dành cho Linux, macOS hoặc khi cần xem từng bước. Đội mới thử cả sản phẩm trên Windows.

```bash
RUSTFLAGS="-C target-cpu=native" cargo build --release --locked --bin hpfn-web
npm ci --prefix dashboard && npm run build --prefix dashboard
npm ci --prefix landing && npm run build --prefix landing
```

Dựng `dashboard` trước `landing`, vì lần dựng đầu xóa sạch `web/`. Sau đó mở hai cửa sổ lệnh ở thư mục gốc:

```bash
target/release/hpfn-web --bind 127.0.0.1:8095 --web web --state target/npc-bot/state
```

```bash
ENGINE_URL=http://127.0.0.1:8095 AI_PORT=8096 node --env-file-if-exists=ai/.env ai/server.mjs
```

Mở http://127.0.0.1:8096.
