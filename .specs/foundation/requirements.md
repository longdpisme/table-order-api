# Requirements

Hệ thống gọi món tại bàn cho một quán ăn. Khách quét mã QR trên bàn, tự chọn món và gọi. Quán không phải ghi order bằng tay.

Repo này là server và API, giữ dữ liệu và mọi luật nghiệp vụ. Giao diện nằm ở [table-order-web](https://github.com/longdpisme/table-order-web).

## In scope

- `ordering`: menu, mã QR của bàn, gọi món, xem order từng bàn. Làm trước.
- `payment`: tính tiền và tạo VietQR có sẵn số tiền và số bàn. Nhân viên xác nhận đã nhận tiền. Làm sau.

## Out of scope

- Nhiều quán hoặc nhiều chi nhánh trong một bản cài.
- Tài khoản người dùng.
- Tự xác nhận tiền về qua dịch vụ ngoài.
- Topping, giảm giá, in bếp, đặt bàn trước, báo cáo doanh thu.

## Constraints

- Khách không đăng nhập và không nhập thông tin cá nhân.
- Nhân viên dùng chung một mã PIN, admin dùng một mã PIN khác.
- Luật nghiệp vụ chỉ nằm ở API. Web không tự quyết định giá, trạng thái hay quyền.

## Acceptance criteria

- [ ] Clone mới chạy được bằng các lệnh ghi trong [AGENTS.md](../../AGENTS.md).
- [ ] GitHub chạy lint, type check, test và build trên mọi PR.

## Open questions

- Quán chạy thật dùng gói trả phí nào thì chưa chốt. Bản thử chạy gói miễn phí, xem [foundation/design.md](design.md).
- PIN đặt trong cấu hình lúc cài. Đổi PIN là đổi cấu hình, chưa có màn hình đổi PIN.
