# Table ordering

## Goals

### In scope

- Admin nhập PIN để thêm, sửa, xóa danh mục và món. Món có tên, giá (VND, số nguyên), danh mục, mô tả và một ảnh. Mô tả, ảnh: không bắt buộc.
- Admin thêm, đổi tên, xóa bàn. Mỗi bàn một mã QR. Admin tạo lại mã thì mã cũ hết hiệu lực.
- Admin và nhân viên đánh dấu món "hết" hoặc "còn".
- Khách mở link trong mã QR, xem menu và gọi món, không cần PIN.
- Cả bàn chung một giỏ. Mỗi món: số lượng 1 đến 20, ghi chú tối đa 200 ký tự.
- Khách gửi giỏ thành một lượt gọi. Gọi được nhiều lượt.
- Lượt đầu của bàn chờ nhân viên nhận hoặc từ chối. Sau khi có một lượt được nhận, các lượt sau vào thẳng.
- Món trong lượt đã nhận đi qua: chờ, đang làm, đã ra. Nhân viên hủy được món đang chờ.
- Nhân viên và admin xem order của từng bàn, kèm tổng tiền tạm tính.
- Nhân viên đóng bàn khi khách về. Bàn trống cho khách mới, order cũ vẫn lưu.

### Out of scope

- Thanh toán và VietQR, thuộc tính năng `payment`.
- Khách tự hủy hoặc sửa món đã gửi.
- Gộp bàn, chuyển bàn.
- Biết ai trong bàn đã chọn món nào.

### Acceptance criteria

#### Menu and tables

- [x] Khi gọi API quản lý mà thiếu PIN hoặc PIN sai, thì bị từ chối và dữ liệu không đổi.
- [x] Khi dùng PIN nhân viên để sửa menu hoặc bàn, thì bị từ chối. Đánh dấu món hết hoặc còn thì được.
- [x] Khi nhập sai PIN 5 lần liên tiếp từ một địa chỉ, thì địa chỉ đó bị khóa nhập PIN 1 phút.
- [x] Khi admin tạo lại mã QR của bàn, thì link cũ báo không hợp lệ và link mới mở đúng bàn.
- [x] Khi admin xóa bàn đang có khách, thì bị từ chối.

#### Ordering

- [x] Khi hai điện thoại cùng mở mã của một bàn, thì món thêm từ máy này có trong giỏ của máy kia.
- [x] Khi số lượng ngoài khoảng 1 đến 20, hoặc ghi chú quá 200 ký tự, thì bị từ chối.
- [x] Khi gửi giỏ trống, thì bị từ chối.
- [x] Khi gửi giỏ có món đã hết, thì không tạo lượt gọi, và báo tên món đã hết.
- [x] Khi hai người bấm gửi cùng lúc, thì chỉ có một lượt gọi được tạo.
- [x] Khi giỏ được gửi, thì giỏ trống lại và giá của từng món được giữ theo lúc gửi, dù sau đó menu đổi giá.
- [x] Khi bàn chưa có lượt nào được nhận, thì lượt mới ở trạng thái chờ nhân viên nhận.
- [x] Khi bàn đã có một lượt được nhận, thì lượt mới được nhận ngay.
- [x] Khi nhân viên từ chối lượt đầu, thì lượt đó không tính tiền và lượt kế tiếp vẫn phải chờ nhận.

#### Serving

- [x] Khi nhân viên đổi trạng thái món, thì chỉ đi theo thứ tự chờ, đang làm, đã ra.
- [x] Khi nhân viên hủy món đang chờ, thì món đó không còn trong tổng tiền. Món đang làm hoặc đã ra thì không hủy được.
- [x] Khi giỏ, lượt gọi hoặc trạng thái của bàn đổi, thì các máy đang xem bàn đó nhận được trong 3 giây.
- [x] Khi nhân viên đóng bàn, thì khách quét lại mã thấy bàn trống, và lượt gọi đầu tiên lại phải chờ nhận.
- [x] Khi đóng bàn còn món chưa ra, thì bị từ chối, trừ khi nhân viên xác nhận vẫn đóng.

## Solution

### Approach

#### Data

```mermaid
erDiagram
  category ||--o{ dish : has
  image |o--o| dish : shows
  dining_table ||--o{ visit : hosts
  visit ||--o{ cart_item : holds
  visit ||--o{ round : has
  round ||--|{ round_item : has
  dish ||--o{ cart_item : in
  dish ||--o{ round_item : from
  dining_table {
    text name
    text token
    int deleted_at
  }
  dish {
    text name
    int price
    text description
    bool sold_out
    int deleted_at
  }
  visit {
    int opened_at
    int closed_at
    int cart_version
  }
  cart_item {
    int quantity
    text note
  }
  round {
    int number
    text status
  }
  round_item {
    text name
    int price
    int quantity
    text note
    text status
  }
```

- `visit`: một lượt khách ngồi bàn. Mỗi bàn tối đa một `visit` đang mở, chặn bằng unique index.
- Quét mã chưa mở `visit`. Thêm món đầu tiên vào giỏ mới mở. Bàn "đang có khách": có `visit` đang mở.
- `round_item` chép tên và giá lúc gửi, nên menu đổi sau đó không ảnh hưởng.
- Xóa bàn, món: chỉ đánh dấu `deleted_at`, để order cũ còn đọc được. Danh mục còn món thì không xóa được.
- Thêm món đã có trong giỏ, cùng ghi chú: cộng dồn số lượng, tối đa vẫn 20.
- Ảnh không món nào dùng: xóa sau một ngày, khi có người tải ảnh mới.
- Tổng tiền tạm tính không lưu. Bằng tổng `price * quantity` của món chưa hủy trong các lượt đã nhận.

#### States

Lượt gọi:

```mermaid
stateDiagram-v2
  [*] --> waiting: gửi, chưa có lượt nào được nhận
  [*] --> accepted: gửi, đã có lượt được nhận
  waiting --> accepted: nhân viên nhận
  waiting --> rejected: nhân viên từ chối
```

Món trong lượt gọi, chỉ đổi được khi lượt đã `accepted`:

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> cooking
  cooking --> served
  pending --> cancelled
```

Mỗi lần đổi kèm điều kiện trạng thái cũ. Hai nhân viên bấm cùng lúc: người sau nhận lỗi `wrong_status`.

#### Access

- Mã QR chứa `<WEB_ORIGIN>/t#<token>`. Token bàn là 128 bit ngẫu nhiên. Tạo lại mã là thay token.
- Đúng PIN: nhận token ký, vai trò `staff` hoặc `admin`, hạn 12 giờ. Khóa ký ghép từ `TOKEN_SECRET` và PIN, nên đổi PIN thì token cũ hết hiệu lực.
- Khi gọi HTTP, token đi trong header `Authorization`. Không nằm trong URL gửi tới server, không ghi vào log.
- Sai PIN 5 lần liên tiếp: IP bị khóa nhập PIN 1 phút. Máy chung wifi của quán chung IP, nên bị khóa cùng nhau. Token đã cấp vẫn dùng được.

#### Endpoints

| Ai | Endpoint | Việc |
| --- | --- | --- |
| Tất cả | `POST /login` | Đổi PIN lấy token |
| Tất cả | `GET /images/:id` | Ảnh món |
| Khách | `GET /table` | Tên bàn, menu, giỏ, các lượt gọi, tổng tiền |
| Khách | `POST /table/cart`, `PATCH` và `DELETE /table/cart/:id` | Thêm, sửa, xóa món trong giỏ |
| Khách | `POST /table/rounds` | Gửi giỏ, kèm `cartVersion` |
| Nhân viên | `GET /staff/tables` | Mọi bàn, lượt gọi và tổng tiền |
| Nhân viên | `POST /staff/rounds/:id/accept`, `POST /staff/rounds/:id/reject` | Nhận hoặc từ chối lượt |
| Nhân viên | `POST /staff/items/:id/status` | Đổi trạng thái hoặc hủy món |
| Nhân viên | `POST /staff/tables/:id/close` | Đóng bàn. `force: true` khi còn món chưa ra |
| Nhân viên | `GET /staff/menu`, `PUT /staff/dishes/:id/sold-out` | Xem menu, đánh dấu hết hoặc còn |
| Admin | `POST`, `PATCH`, `DELETE` ở `/admin/categories`, `/admin/dishes`, `/admin/tables` | Quản lý menu và bàn |
| Admin | `GET /admin/tables` | Các bàn kèm token để vẽ mã QR |
| Admin | `POST /admin/images` | Tải ảnh, JPEG, PNG hoặc WebP, tối đa 500 KB |
| Admin | `POST /admin/tables/:id/token` | Tạo lại mã QR |
| Tất cả | `GET /live` | WebSocket |

- Admin gọi được mọi endpoint của nhân viên.
- Bàn còn món chưa ra: có lượt `waiting`, hoặc món `pending` hay `cooking`.
- Đóng bằng `force`: lượt và món đó giữ nguyên trạng thái trong order cũ.

#### Sending the cart

```mermaid
sequenceDiagram
  participant A as Khách A
  participant S as API
  participant B as Khách B
  A->>S: gửi giỏ, cartVersion 7
  B->>S: gửi giỏ, cartVersion 7
  Note over S: một transaction: so version, kiểm món hết,<br/>tạo lượt, xóa giỏ, tăng version
  S-->>A: đã tạo lượt
  S-->>B: lỗi cart_changed
  S-->>A: WebSocket: giỏ trống, lượt mới
  S-->>B: WebSocket: giỏ trống, lượt mới
```

Giỏ đổi thì `cart_version` tăng 1. Khách chỉ gửi đúng giỏ đang thấy. Bấm lại sau khi mất mạng không tạo lượt thứ hai.

#### Live updates

- Tin đầu tiên của máy khách là token. Sau 5 giây chưa có token hợp lệ: server đóng kết nối.
- Server gửi ngay toàn bộ trạng thái, gửi lại toàn bộ sau mỗi thay đổi. Mất mạng chỉ cần nối lại, khỏi ghép tin bị sót.
- Khách nhận bàn mình. Nhân viên nhận mọi bàn.
- Token bị thay hoặc hết hạn: server đóng kết nối với mã riêng.
- Server trả lời mỗi lần ping. Không có trả lời: máy khách tự nối lại, để màn hình nhân viên không đứng im mà không ai biết.
- Máy khách im lặng quá 75 giây: server bỏ kết nối.

#### Errors

Lỗi có dạng `{ "error": { "code": "...", ... } }`. Web chọn câu hiển thị theo `code`.

| HTTP | `code` |
| --- | --- |
| 400 | `invalid_input` |
| 401 | `wrong_pin`, `invalid_token` |
| 403 | `forbidden` |
| 404 | `not_found` |
| 409 | `cart_empty`, `cart_changed`, `sold_out` kèm tên món, `wrong_status`, `table_in_use`, `category_in_use`, `unserved_items` |
| 429 | `pin_locked` kèm số giây còn lại |
| 500 | `internal` |

Món bị xóa khỏi menu khi đang trong giỏ: báo như món đã hết.

#### Tests

Test gọi API qua HTTP và WebSocket thật, file SQLite tạm, đồng hồ giả. Mỗi tiêu chí trong [Goals](#goals) có ít nhất một test.

### Decisions

- **Ảnh món lưu trong database.** Why: gói miễn phí của Render không giữ file trên ổ đĩa, một quán chỉ vài trăm ảnh nhỏ. Rejected: S3, R2, vì thêm một tài khoản phải quản lý.
- **Gửi lại toàn bộ trạng thái sau mỗi thay đổi.** Why: các máy không lệch dữ liệu, dữ liệu một quán lại nhỏ. Rejected: chỉ gửi phần thay đổi, vì phải xử lý tin sót, tin sai thứ tự.
- **Token ký, không lưu phiên đăng nhập.** Why: khỏi bảng phiên, server khởi động lại không bắt nhập lại PIN. Đổi lại: thu hồi quyền của một máy phải đổi PIN. Rejected: lưu phiên trong database, vì chưa cần thu hồi từng máy.
- **Không chặn được người đã có mã QR đặt món khi bàn đang phục vụ.** Why: các lượt sau vào thẳng, theo [Goals](#goals). Bị phá: nhân viên hủy món đang chờ, admin tạo lại mã. Rejected: kiểm tra vị trí hoặc wifi của khách, vì khách phải cấp quyền hoặc đổi mạng.
