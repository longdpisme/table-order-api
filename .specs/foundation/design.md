# Design

## Approach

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

Biến môi trường, server không chạy nếu thiếu hoặc sai:

| Tên | Nội dung |
| --- | --- |
| `ADMIN_PIN`, `STAFF_PIN` | Từ 6 đến 12 chữ số, hai PIN phải khác nhau |
| `TOKEN_SECRET` | Khóa ký, từ 32 ký tự |
| `WEB_ORIGIN` | Địa chỉ của web, để cho phép CORS và WebSocket |
| `DATABASE_URL`, `DATABASE_AUTH_TOKEN` | Turso. Không đặt thì dùng file SQLite trên máy |

## Decisions

- **TypeScript, Node 24, Fastify.** Why: cùng ngôn ngữ với web, cùng stack với strangr nên quen tay. Rejected: Go hoặc Java, vì thêm một ngôn ngữ mà quán nhỏ không cần tốc độ đó.
- **SQLite qua `@libsql/client`.** Why: chạy trên máy và test dùng một file, chạy thật dùng Turso, không đổi code. Rejected: PostgreSQL, vì thêm một dịch vụ khi chỉ có một tiến trình.
- **Render và Turso, gói miễn phí.** Why: không cần thẻ, strangr đã chạy như vậy. Đổi lại, [server ngủ sau 15 phút không có ai dùng](https://render.com/docs/free), lần mở sau đó chờ khoảng 1 phút. Quán chạy thật nên lên gói trả phí, không phải sửa code. Rejected: máy đặt tại quán, vì quán phải tự trông máy và mạng.
- **WebSocket, máy khách ping mỗi 30 giây.** Why: báo thay đổi ngay, và [Render giữ server thức khi còn nhận tin WebSocket](https://render.com/changelog/free-web-services-now-remain-active-while-receiving-websocket-messages.md). Rejected: Server-Sent Events, vì chỉ có chiều server gửi xuống nên khách ngồi ăn lâu thì server vẫn ngủ; hỏi lại mỗi 2 giây, vì tốn lượt đọc database cả khi không có gì đổi.
- **Kiểu dữ liệu của API nằm trong một file `src/contract.ts`, web chép về.** Why: hai repo dùng chung một định nghĩa mà không phải phát hành package. Rejected: package npm riêng, vì mỗi lần đổi phải phát hành; sinh từ OpenAPI, vì công cụ sinh kiểu chưa hỗ trợ TypeScript 7.
