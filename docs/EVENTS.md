# Sự kiện hành vi: hướng dẫn cho tác giả ứng dụng nhúng

Cá nhân hoá (xếp hạng bài báo, sở thích, nhắc việc) dựa trên một nhật ký hành vi theo từng người dùng
(`ai_portal.user_events`). Giao diện Portal tự ghi các sự kiện của mình; ứng dụng nhúng (iframe) gửi sự kiện của mình
về Portal bằng `postMessage`, Portal chuyển tiếp đến `POST /api/events` kèm phiên đăng nhập của người dùng.

Quyền riêng tư: người dùng tắt được theo dõi (Quyền riêng tư và dữ liệu), xem/xuất/đặt lại dữ liệu của mình. Khi đã tắt,
máy chủ bỏ qua mọi sự kiện. Khách (chưa đăng nhập) không được ghi. Ứng dụng KHÔNG cần kiểm tra các điều này.

## Giao thức postMessage

Từ trong iframe của ứng dụng:

```js
window.parent.postMessage(
  {
    source: "aiportal-event",
    events: [
      {
        type: "paper_open",            // bắt buộc, một trong danh sách bên dưới
        objectType: "paper",           // tuỳ chọn, ≤ 60 ký tự
        objectId: "doi:10.1000/abc",   // tuỳ chọn, ≤ 300 ký tự
        payload: { title: "Tên bài" }, // tuỳ chọn, xem mẫu theo loại
        sessionKey: "phiên-ngắn",      // tuỳ chọn, ≤ 80 ký tự: gom các sự kiện cùng một phiên làm việc
      },
    ],
  },
  "*"
)
```

- Mỗi tin nhắn tối đa 20 sự kiện; Portal gom lô (tối đa 50/yêu cầu), mỗi người tối đa 300 sự kiện/phút.
- Portal chỉ nhận tin nhắn đến từ một `<iframe>` nằm trong trang và có origin cùng gốc với Portal hoặc là origin của một
  ứng dụng đã đăng ký trong danh sách công cụ. Tin từ nơi khác bị bỏ.
- Trường `source` của sự kiện do Portal gán (`embed:<alias>` theo iframe); ứng dụng không tự khai được. Nhánh thử
  nghiệm (`arm`) cũng do máy chủ gán.
- Payload bị làm sạch: chuỗi ≤ 500 ký tự, sâu ≤ 4 cấp, ≤ 40 khoá, tổng ≤ 4 KB (quá cỡ thì chỉ giữ `{_truncated:true}`).
  Đừng đưa email, họ tên, số điện thoại hay nội dung riêng tư vào payload.

Gợi ý hàm tiện ích:

```js
function track(type, fields = {}) {
  try {
    window.parent.postMessage({ source: "aiportal-event", events: [{ type, ...fields }] }, "*")
  } catch {}
}
```

## Loại sự kiện

| `type` | Khi nào gửi | Payload gợi ý |
|---|---|---|
| `search` | người dùng chạy một truy vấn | `{ query, stage?, filters?, resultCount? }` |
| `paper_view` | xem chi tiết một bài | `{ title }` (khuyến nghị) |
| `paper_open` | mở liên kết gốc/tệp | `{ title }` |
| `paper_download` | tải tệp | `{ title }` |
| `paper_save` / `paper_unsave` | lưu / bỏ lưu | `{ title }` (Portal tự ghi khi dùng `/api/saved-papers`) |
| `paper_feedback` | 👍 (`1`) hoặc 👎 (`-1`) | `{ value: 1 \| -1, query?, rank?, reasons?, title? }` |
| `read_time` | thời gian đọc | `{ seconds }` |
| `tool_open` | mở một công cụ | `objectType: "tool"`, `objectId: <alias>` |
| `suggestion_shown` | hiện một gợi ý | `{ kind? }` |
| `suggestion_feedback` | phản hồi gợi ý | `{ value: 1 \| -1 }` |
| `interest_edit` | xác nhận/bỏ/thêm sở thích | `{ action }` (Portal tự ghi) |
| `advice_shown` / `advice_dismiss` | gợi ý dự án hiện/bị bỏ qua | `{ ruleId }` |

Ba loại dưới đây do một đoạn mã chung của Portal tự gửi từ mọi công cụ nhúng (`backend/src/lib/embed-usage.ts`), ứng dụng
**không** tự gửi. Mặc định **tắt**; chỉ chạy khi quản trị viên đặt cấu hình `TOOL_USAGE_EVENTS=on`, và chỉ nên bật sau khi
trang «Quyền riêng tư và dữ liệu» đã ghi các mục này. Không ghi nội dung, tên tệp, chữ đã chép hay tham số trên địa chỉ.

| `type` | Khi nào | Payload |
|---|---|---|
| `tool_result_shown` | công cụ trả xong một lượt chạy (lệnh gọi POST tới các đường dẫn hỏi, phân tích, kiểm tra, tạo) | `{ rid, op, ok, status, ms }`, `rid` là mã ngẫu nhiên của lượt chạy, `op` là đường dẫn đã thay mã bằng `:id` |
| `tool_result_action` | xuất tệp, chép, in | `{ action: export \| copy \| print, format?, via?, rid? }`, `rid` là lượt chạy thành công gần nhất trước đó |
| `tool_active` | thời gian thật sự dùng | `{ seconds }`, chỉ tính khi trang đang hiện và có thao tác trong 60 giây gần nhất |

«Chạy lại» và «bỏ kết quả» không ghi riêng mà suy ra khi phân tích: cùng `op` lặp lại, hoặc lượt chạy không có
`tool_result_action` nào theo sau trong cùng `sessionKey`.

`experiment_exposure` chỉ do máy chủ ghi; sự kiện loại này gửi từ trình duyệt bị bỏ.
Loại không có trong bảng bị từ chối. Thêm loại mới: sửa `EVENT_TYPES` trong `backend/src/lib/events/record.ts`
và `ALLOWED_TYPES` trong `frontend/components/event-bridge.tsx`.

`title` trong payload của `paper_view`/`paper_open`/`paper_download` giúp hệ thống suy ra chủ đề quan tâm;
không có thì sự kiện vẫn được ghi nhưng không đóng góp vào suy luận sở thích.

## Dùng trong mã Portal (không phải iframe)

```ts
import { trackEvent } from "@/lib/events"
trackEvent({ type: "paper_open", objectType: "paper", objectId: paper.key, payload: { title: paper.title } })
```

`trackEvent` gom lô (20 sự kiện hoặc 5 giây), đẩy phần còn lại khi ẩn tab/đóng trang, không bao giờ ném lỗi.
Cần gắn `<EventBridge />` (`frontend/components/event-bridge.tsx`) một lần trong layout dashboard để nhận tin từ iframe.

## Điều quản trị viên cần biết

- Tổng hợp theo loại/ngày/nhánh: Admin → Dữ liệu nghiên cứu (`/api/admin/research-data/summary`).
- Xuất CSV ẩn danh: mã người dùng và mã phiên băm HMAC; không có email/tên; `object_id` chỉ giữ cho bài báo và công cụ;
  chỉ các khoá `stage, value, rank, resultCount, seconds, experiment` của payload được xuất; câu truy vấn chỉ xuất khi chọn
  rõ «Kèm câu truy vấn». Khoá băm: cấu hình `RESEARCH_EXPORT_SALT`, nếu trống thì dẫn xuất từ `NEXTAUTH_SECRET`.
- «Đặt lại» của người dùng đánh dấu `deleted_at` (xoá mềm): các sự kiện đó không còn được đếm hay xuất, nhưng dòng vẫn
  nằm trong cơ sở dữ liệu cho đến khi quản trị viên chủ động dọn.
