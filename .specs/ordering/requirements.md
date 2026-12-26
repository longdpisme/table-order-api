# Requirements

## In scope

- Admin nhập PIN để thêm, sửa, xóa danh mục và món. Món có tên, giá (VND, số nguyên), danh mục, mô tả và một ảnh. Mô tả và ảnh không bắt buộc.
- Admin thêm, đổi tên, xóa bàn. Mỗi bàn có một mã QR riêng. Admin tạo lại được mã, mã cũ hết hiệu lực.
- Admin và nhân viên đánh dấu món "hết" hoặc "còn".
- Khách mở link trong mã QR, xem menu và gọi món, không cần PIN.
- Cả bàn dùng chung một giỏ. Mỗi món trong giỏ có số lượng từ 1 đến 20 và ghi chú tối đa 200 ký tự.
- Khách gửi giỏ thành một lượt gọi, và gọi thêm được nhiều lượt.
- Lượt đầu của bàn chờ nhân viên nhận hoặc từ chối. Sau khi có một lượt được nhận, các lượt sau vào thẳng.
- Món trong lượt đã nhận đi qua: chờ, đang làm, đã ra. Nhân viên hủy được món đang chờ.
- Nhân viên và admin xem order của từng bàn, kèm tổng tiền tạm tính.
- Nhân viên đóng bàn khi khách về. Bàn trống lại cho khách mới, order cũ vẫn được lưu.

## Out of scope

- Thanh toán và VietQR, thuộc tính năng `payment`.
- Khách tự hủy hoặc sửa món đã gửi.
- Gộp bàn, chuyển bàn.
- Biết ai trong bàn đã chọn món nào.

## Acceptance criteria

### Menu and tables

- [ ] Khi gọi API quản lý mà thiếu PIN hoặc PIN sai, thì bị từ chối và dữ liệu không đổi.
- [ ] Khi dùng PIN nhân viên để sửa menu hoặc bàn, thì bị từ chối. Đánh dấu món hết hoặc còn thì được.
- [ ] Khi nhập sai PIN 5 lần liên tiếp từ một địa chỉ, thì địa chỉ đó bị khóa nhập PIN 1 phút.
- [ ] Khi admin tạo lại mã QR của bàn, thì link cũ báo không hợp lệ và link mới mở đúng bàn.
- [ ] Khi admin xóa bàn đang có khách, thì bị từ chối.

### Ordering

- [ ] Khi hai điện thoại cùng mở mã của một bàn, thì món thêm từ máy này có trong giỏ của máy kia.
- [ ] Khi số lượng ngoài khoảng 1 đến 20, hoặc ghi chú quá 200 ký tự, thì bị từ chối.
- [ ] Khi gửi giỏ trống, thì bị từ chối.
- [ ] Khi gửi giỏ có món đã hết, thì không tạo lượt gọi, và báo tên món đã hết.
- [ ] Khi hai người bấm gửi cùng lúc, thì chỉ có một lượt gọi được tạo.
- [ ] Khi giỏ được gửi, thì giỏ trống lại và giá của từng món được giữ theo lúc gửi, dù sau đó menu đổi giá.
- [ ] Khi bàn chưa có lượt nào được nhận, thì lượt mới ở trạng thái chờ nhân viên nhận.
- [ ] Khi bàn đã có một lượt được nhận, thì lượt mới được nhận ngay.
- [ ] Khi nhân viên từ chối lượt đầu, thì lượt đó không tính tiền và lượt kế tiếp vẫn phải chờ nhận.

### Serving

- [ ] Khi nhân viên đổi trạng thái món, thì chỉ đi theo thứ tự chờ, đang làm, đã ra.
- [ ] Khi nhân viên hủy món đang chờ, thì món đó không còn trong tổng tiền. Món đang làm hoặc đã ra thì không hủy được.
- [ ] Khi giỏ, lượt gọi hoặc trạng thái của bàn đổi, thì các máy đang xem bàn đó nhận được trong 3 giây.
- [ ] Khi nhân viên đóng bàn, thì khách quét lại mã thấy bàn trống, và lượt gọi đầu tiên lại phải chờ nhận.
- [ ] Khi đóng bàn còn món chưa ra, thì bị từ chối, trừ khi nhân viên xác nhận vẫn đóng.
