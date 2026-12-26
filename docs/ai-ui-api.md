# Nối NPC-Bot vào giao diện

Ngày 2026-12-26. Dành cho người gắn NPC-Bot vào trang của đội. API của phần tính nằm ở `docs/final-ui-api.md`.

## TL;DR

- Gắn component `NpcBot` với hai props `active` và `goTo`, rồi chuyển `/api/ai` tới máy chủ NPC-Bot.
- Máy chủ NPC-Bot là `node ai/server.mjs` (Node 24, không cần cài gói), nghe ở `127.0.0.1:8096`.
- NPC-Bot tắt hoặc mất mạng thì các trang khác vẫn chạy đủ.

## Chạy và cấu hình

| Biến | Đặt cho | Ý nghĩa | Mặc định |
| --- | --- | --- | --- |
| `HPFN_SERVER` | Vite | Máy chủ tính, nhận `/api/final` và `/healthz` | `http://127.0.0.1:8090` |
| `NPC_BOT_URL` | Vite | Máy chủ NPC-Bot, nhận `/api/ai` | `http://127.0.0.1:8096` |
| `ENGINE_URL` | NPC-Bot | Máy chủ tính mà bot gọi | `http://127.0.0.1:8090` |
| `AI_PORT` | NPC-Bot | Cổng của bot | `8096` |

`HPFN_SERVER` và `ENGINE_URL` phải trỏ tới cùng một máy chủ tính. Khóa OpenAI và hạn mức chi nằm trong `ai/.env`, theo mẫu `ai/.env.example`. Khóa không bao giờ đi vào giao diện.

Bot chỉ nhận `Host` là `127.0.0.1` hoặc `localhost`, nơi khác nhận lỗi 403. Khi mở ra ngoài, proxy phía trước phải đổi `Host` thành địa chỉ của bot. Proxy của Vite trong `dashboard/vite.config.ts` đã làm việc này. Mọi đường không bắt đầu bằng `/api/ai/` được bot chuyển thẳng tới `ENGINE_URL`.

## Gắn vào trang

```tsx
import NpcBot from "./features/npcbot/NpcBot"

<div hidden={tab !== "bot"}>
  <NpcBot active={tab === "bot"} goTo={target => open(pages[target])} />
</div>
```

- `active`: `true` khi trang đang hiện. Bot chỉ hỏi máy chủ và tải danh sách kế hoạch lúc này.
- `goTo(target)`: `target` là `"order"`, `"plans"` hoặc `"marker"`. Trang của đội tự đổi sang trang tương ứng (`open` và `pages` ở trên là hàm của trang).
- Giữ component trong cây và ẩn bằng `hidden`. Gỡ ra thì mất đoạn chat.
- Cần chép cả thư mục `dashboard/src/features/npcbot/`. Thư mục này dùng thêm hàm `num` trong `dashboard/src/lib/format.ts` và gói `lucide-react`.
- Bot nhớ kế hoạch đã chọn trong `localStorage`, khóa `hpfn-npc-plan`.

## CSS cần mang theo

1. Khối cuối `dashboard/src/styles/tokens.css`, từ chú thích “Only the visible chat” tới hết file. Khối này giả định trang có dạng `#root > header, main` và mỗi trang là một `main > div`. Khung khác thì sửa bộ chọn cho khớp.
2. Biến màu: `--surface`, `--surface-muted`, `--fg`, `--fg-muted`, `--border`, `--border-strong`, `--primary`, `--primary-soft`, `--accent`, `--accent-soft`, `--success`, `--success-soft`, `--ring`.
3. Kiểu nền cho `button`, `button.primary`, `select`, `input`, `table`, `th`, `td`, `.lucide`, `.hint` và `[role="alert"]`. Bot dựa vào các kiểu này trong `tokens.css`. Trang nào không có thì chép sang và giới hạn trong `.npc-chat` để không đổi nút của trang khác. Hộp “Hỏi đáp” cũng nằm trong `.npc-chat`.

## Các đường /api/ai

Gửi JSON với `Content-Type: application/json`, tối đa 64 KB. `Settings` luôn đủ các trường, độ dài bằng mm, `null` là tự động:

```json
{"mode":"set","limits":{"table_len":6000,"max_sets":6,"max_plies":null}}
```

| Gọi | Gửi | Nhận |
| --- | --- | --- |
| `GET /api/ai/health` | | `{ready, reason, model, spent_usd, cap_usd}`. `reason` là `null`, `no_key`, `budget` hoặc `model` |
| `GET /api/ai/topics` | | `[{id, group, name}]` |
| `GET /api/ai/topics/{id}?plan_id=` | `plan_id` có thể bỏ | câu trả lời `explain`, không tốn tiền AI |
| `POST /api/ai/ask` | xem dưới | một câu trả lời |
| `POST /api/ai/run` | xem dưới | `{run_id}` |
| `GET /api/ai/run/{run_id}` | gọi mỗi giây | tiến độ và kết luận |

### POST /api/ai/ask

```json
{"text":"Bàn cắt dài 6 mét","plan_id":"abcdef0123456789","order_id":null,"draft":null,"previous":[]}
```

- `text` từ 1 đến 500 ký tự. Gửi `plan_id` hoặc `order_id`, không cần cả hai.
- `draft` là `Settings` đang xem trước, hoặc `null`. `previous` là tối đa 2 lượt gần nhất, dạng `{user, bot}`.
- Có thể thêm `run_id` (UUID), `tied`, `one_way`. Component đã tự gửi.
- Đơn chưa có kế hoạch thì gửi thêm `order`: `{"width":1500,"order":[{"size":"S","quantity":245}]}`, lấy từ câu trả lời của `POST /orders` hoặc `/variant`. Thiếu trường này thì câu đổi khổ, đổi cỡ nhận lỗi 400.

Mọi câu trả lời có `intent` và `message`. Các trường khác tùy `intent`:

| `intent` | Dùng để |
| --- | --- |
| `set`, `compare`, `find`, `goal` | Đề xuất: `current`, `base`, `scenarios`, `notes`. Chưa chạy gì |
| `choose` | Bảng phương án: `rows`, `best`, `price`, `warning` |
| `waste` | Bảng vải thừa theo sơ đồ: `option`, `marker_id`, `rows` |
| `explain` | `topics`, `related`, `facts`, `tab` |
| `order` | Đổi khổ vải, số lượng, cỡ: `before`, `after`, `change`. Chưa tạo đơn |
| `navigate` | `tab` cần mở |
| `clarify`, `refuse` | Chỉ có `message`, thêm `reason` khi từ chối |

Với `order`, `change` có dạng `{order_id, width, order}`, phần không đổi là `null`. Khi người dùng bấm “Tạo đơn mới”, giao diện gửi `width` và `order` tới `POST /api/final/orders/{order_id}/variant`. Danh sách `order` luôn đủ mọi cỡ, kể cả cỡ giữ nguyên.

### POST /api/ai/run

Chỉ gọi khi người dùng bấm “Chạy thử”.

```json
{"request_id":"3f2b8c1e-5d4a-4f6b-9a7c-0e1d2c3b4a59","plan_id":"abcdef0123456789","order_id":null,"minutes":1,
 "base":{"mode":"set","limits":{"table_len":5000,"max_sets":4,"max_plies":60}},
 "scenarios":[{"id":"S1","settings":{"mode":"set","limits":{"table_len":6000,"max_sets":6,"max_plies":60}}}]}
```

- `request_id` là UUID do trình duyệt tạo. Gửi lại cùng mã thì không chạy hai lần.
- `order_name` (1 đến 120 ký tự, có thể bỏ) là tên hiện trong lịch sử khi chạy từ `order_id`.
- `minutes` từ 1 đến 5. Tối đa 3 `scenarios`, có `goal` thì từ 1 đến 4.
- Mỗi lượt là một kế hoạch thật trong lịch sử, dùng chung hàng đợi với `POST /plans`.

`GET /api/ai/run/{run_id}` trả `state` (`running` hoặc `done`), `items`, `best`, `conclusion`, thêm `goal` và `reached_id` khi có mục tiêu. Danh sách lượt chạy chỉ nằm trong bộ nhớ. Bật lại bot thì đường này trả 404, kế hoạch vẫn còn trong `GET /api/final/plans`.

### Lỗi

Luôn có dạng `{"error":"câu tiếng Việt","code":"mã"}`.

| Mã HTTP | `code` | Khi nào |
| --- | --- | --- |
| 400 | `invalid` | Thiếu trường, sai kiểu, sai mã |
| 403 | `forbidden` | `Host` lạ |
| 404 | `not_found` | Không có kế hoạch, lượt chạy hoặc đường này |
| 413, 415 | `too_large`, `content_type` | Quá 64 KB, hoặc không phải JSON |
| 502 | `engine_down` | Không gọi được máy chủ tính |
| 503 | `ai_off`, `ai_down`, `ai_budget` | Chưa có khóa, AI không trả lời, hết hạn mức |

## Lưu ý với đơn đổi khổ hoặc đổi cỡ

- Đơn từ `POST /orders/{order_id}/variant` dùng được với bot như mọi đơn khác, sau khi đã có kế hoạch.
- Component tự hiện `warnings` khi tải đơn và khi chọn kế hoạch, ví dụ cỡ ước tính chưa có rập thật.
- Bot hiểu câu đổi khổ vải, số lượng và cỡ, như “đổi khổ 145” hay “đổi thành 2 XL 1 XS”. Thẻ xem trước là `OrderChange.tsx`. Bấm “Tạo đơn mới” thì bot chuyển sang đơn mới, đơn gốc giữ nguyên.
- Bot không đổi được hình rập. Muốn đổi thì tải file mới.
