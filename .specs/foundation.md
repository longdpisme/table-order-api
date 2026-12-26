# Foundation

## Requirements

Hệ thống gọi món tại bàn cho một quán ăn. Khách quét mã QR trên bàn, tự chọn món và gọi. Quán không phải ghi order bằng tay.

Repo này là server và API, giữ dữ liệu và mọi luật nghiệp vụ. Giao diện nằm ở [table-order-web](https://github.com/longdpisme/table-order-web).

### In scope

- `ordering`: menu, mã QR của bàn, gọi món, xem order từng bàn. Làm trước.
- `payment`: tính tiền và tạo VietQR có sẵn số tiền và số bàn. Nhân viên xác nhận đã nhận tiền. Làm sau.

### Out of scope

- Nhiều quán hoặc nhiều chi nhánh trong một bản cài.
- Tài khoản người dùng.
- Tự xác nhận tiền về qua dịch vụ ngoài.
- Topping, giảm giá, in bếp, đặt bàn trước, báo cáo doanh thu.

### Constraints

- Khách không đăng nhập và không nhập thông tin cá nhân.
- Nhân viên dùng chung một mã PIN, admin dùng một mã PIN khác.
- Luật nghiệp vụ chỉ nằm ở API. Web không tự quyết định giá, trạng thái hay quyền.

### Acceptance criteria

- [x] Clone mới chạy được bằng các lệnh ghi trong [AGENTS.md](../AGENTS.md).
- [x] GitHub chạy lint, type check, test và build trên mọi PR.

### Open questions

- Quán chạy thật dùng gói trả phí nào thì chưa chốt. Bản thử chạy gói miễn phí, xem [foundation.md#design](foundation.md#design).
- PIN đặt trong cấu hình lúc cài. Đổi PIN là đổi cấu hình, chưa có màn hình đổi PIN.

## Design

### Approach

```mermaid
flowchart LR
  guest[Điện thoại khách]
  staff[Máy nhân viên, admin]
  web["table-order-web<br/>file tĩnh, Render"]
  api["table-order-api<br/>một tiến trình Node, Render"]
  db[("SQLite<br/>Turso")]
  guest --> web
  staff --> web
  guest <-->|HTTP, WebSocket| api
  staff <-->|HTTP, WebSocket| api
  api --> db
```

- Mọi dữ liệu nằm trong database, kể cả giỏ và ảnh món. Server khởi động lại không mất order.
- Bộ nhớ của server chỉ giữ kết nối WebSocket và số lần nhập sai PIN.
- Lệnh đi qua HTTP. WebSocket chỉ để server báo thay đổi.
- Logic nằm trong hàm thuần: nhận trạng thái và lệnh, trả về thay đổi hoặc lỗi. Phần đọc ghi database và HTTP bọc bên ngoài.

Biến môi trường, server không chạy nếu một biến bắt buộc thiếu hoặc sai:

| Tên | Nội dung |
| --- | --- |
| `ADMIN_PIN`, `STAFF_PIN` | Từ 6 đến 12 chữ số, hai PIN phải khác nhau |
| `TOKEN_SECRET` | Khóa ký, từ 32 ký tự |
| `WEB_ORIGIN` | Địa chỉ của web, để cho phép CORS và WebSocket |
| `DATABASE_URL`, `DATABASE_AUTH_TOKEN` | Không bắt buộc. Turso. Không đặt thì dùng file SQLite trên máy |
| `CLIENT_IP_HEADER` | Không bắt buộc. Tên header mà proxy ghi địa chỉ IP thật của khách, để khóa PIN đúng máy |
| `HOST`, `PORT` | Không bắt buộc. Mặc định `127.0.0.1` và `3000` |

### Decisions

- **TypeScript, Node 24, Fastify.** Why: cùng ngôn ngữ với web, cùng stack với strangr nên quen tay. Rejected: Go hoặc Java, vì thêm một ngôn ngữ mà quán nhỏ không cần tốc độ đó.
- **SQLite qua `@libsql/client`.** Why: chạy trên máy và test dùng một file, chạy thật dùng Turso, không đổi code. Rejected: PostgreSQL, vì thêm một dịch vụ khi chỉ có một tiến trình.
- **Render và Turso, gói miễn phí.** Why: không cần thẻ, strangr đã chạy như vậy. Đổi lại, [server ngủ sau 15 phút không có ai dùng](https://render.com/docs/free), lần mở sau đó chờ khoảng 1 phút. Quán chạy thật nên lên gói trả phí, không phải sửa code. Rejected: máy đặt tại quán, vì quán phải tự trông máy và mạng.
- **WebSocket, máy khách ping mỗi 30 giây.** Why: báo thay đổi ngay, và [Render giữ server thức khi còn nhận tin WebSocket](https://render.com/changelog/free-web-services-now-remain-active-while-receiving-websocket-messages.md). Rejected: Server-Sent Events, vì chỉ có chiều server gửi xuống nên khách ngồi ăn lâu thì server vẫn ngủ; hỏi lại mỗi 2 giây, vì tốn lượt đọc database cả khi không có gì đổi.
- **Kiểu dữ liệu của API nằm trong một file `src/contract.ts`, web chép về.** Why: hai repo dùng chung một định nghĩa mà không phải phát hành package. Rejected: package npm riêng, vì mỗi lần đổi phải phát hành; sinh từ OpenAPI, vì công cụ sinh kiểu chưa hỗ trợ TypeScript 7.
