# Tasks

Làm sau các việc trong [foundation/tasks.md](../foundation/tasks.md). Mỗi việc gồm cả test cho các tiêu chí nó đáp ứng trong [requirements.md](requirements.md).

## Base

- [ ] Viết `src/contract.ts`: kiểu dữ liệu của mọi endpoint, tin WebSocket và mã lỗi. File này không import code khác của server.
- [ ] Tạo các bảng theo [design.md](design.md), kèm unique index cho một `visit` đang mở mỗi bàn.
- [ ] Trả lỗi theo một dạng chung. Kiểm tra mọi dữ liệu vào. Log không có token, PIN và ghi chú của khách.

## Access

- [ ] `POST /login`: so PIN, cấp token ký 12 giờ, khóa IP 1 phút sau 5 lần sai liên tiếp.
- [ ] Chặn theo vai trò ở `/staff` và `/admin`: thiếu hoặc sai token, nhân viên gọi phần của admin.

## Menu and tables

- [ ] Thêm, sửa, xóa danh mục và món. Danh mục còn món thì không xóa được.
- [ ] Tải ảnh và trả ảnh. Từ chối file quá 500 KB hoặc không phải JPEG, PNG, WebP.
- [ ] `GET /staff/menu` và đánh dấu món hết hoặc còn, bằng cả PIN nhân viên và PIN admin.
- [ ] Thêm, đổi tên, xóa bàn, tạo lại mã. Mã cũ báo không hợp lệ, bàn đang có khách thì không xóa được.

## Ordering

- [ ] `GET /table`: tên bàn, menu, giỏ, các lượt gọi, tổng tiền.
- [ ] Giỏ chung: thêm, sửa, xóa món. Mở `visit` khi thêm món đầu tiên. Kiểm tra số lượng và ghi chú, tăng `cart_version` mỗi lần đổi.
- [ ] Gửi giỏ trong một transaction: giỏ trống, giỏ vừa đổi, món hết, hai người gửi cùng lúc, giữ giá lúc gửi, trạng thái đầu của lượt.

## Serving

- [ ] `GET /staff/tables`: mọi bàn, lượt gọi và tổng tiền tạm tính.
- [ ] Nhận và từ chối lượt gọi.
- [ ] Đổi trạng thái món theo thứ tự, hủy món đang chờ.
- [ ] Đóng bàn, có `force` khi còn món chưa ra. Khách sau thấy bàn trống và lượt đầu lại chờ nhận.

## Live updates

- [ ] `GET /live`: nhận token ở tin đầu, gửi toàn bộ trạng thái, đóng kết nối khi token sai, bị thay hoặc hết hạn.
- [ ] Báo cho đúng máy sau mỗi thay đổi: khách nhận bàn mình, nhân viên nhận mọi bàn. Đo trong test là dưới 3 giây.

## Finish

- [ ] Chạy thử cả luồng từ quét mã đến đóng bàn trên bản build, tick các tiêu chí đã có test pass.
