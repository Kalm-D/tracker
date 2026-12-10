# Trading: bắt nhịp hồi theo dữ liệu cuối phiên

Tab Trading mới tích hợp năm bộ nhận diện: Bollinger quay vào dải, phân kỳ dương RSI, quá bán tại hỗ trợ, Wyckoff Spring và bán tháo kiệt sức. Chỉ báo chạy bằng JavaScript trên chuỗi đang có trong ứng dụng, không gọi API mới, không đặt lệnh hay gửi cảnh báo. Giữ bộ quét cũ trong nguồn để phục vụ kiểm thử đối chiếu, nhưng tab mới không sử dụng bộ cũ.

## Dữ liệu tối thiểu

Có ít nhất 121 nến ngày đủ phiên, cùng sàn, theo lịch đã xác minh; cần đủ 200 nến để xét nhánh SMA200. Phiên trong bảng luôn theo ngày nguồn, không lấy phiên trong tương lai để xác nhận đáy. Chỉ hiện kết quả phiên đã đóng; kết quả của phiên cũ có nhãn xem lại và không dùng để vào lệnh.

CSV được chủ tài khoản xác nhận là cuối phiên có thể bổ sung cột tùy chọn:

```csv
ticker,exchange,date,open,high,low,close,volume,value_matched_vnd,floor_price_vnd,close_buy_volume,close_sell_volume
```

`value_matched_vnd` là GTGD khớp thực trong phiên (VND), không dùng cột `value` hoặc giá đóng cửa nhân khối lượng. `floor_price_vnd` là giá sàn chính thức, không tính từ giá đóng cửa hôm trước; `close_buy_volume` và `close_sell_volume` là dư mua/bán quan sát ở cuối phiên (cổ phiếu, 0 khác chưa có). Chỉ nhập số liệu có nguồn và khớp ngày/mã/sàn; không tự điền 0 cho trường thiếu. Nạp CSV dùng đường nhập dữ liệu sẵn có; không cần đưa dữ liệu vào repo. Bản nến DNSE hiện có không tự mang các cột này. Không có GTGD thực cho đủ 20 phiên thì không xét mã; thiếu thông tin xác nhận dư mua cuối phiên thì không có điểm mua. Bộ lọc bất thường có thể đánh dấu mẫu nến biên rất hẹp kèm đột biến giá trị, không xác định được giao dịch thao túng.

## Cách đọc

- **Chờ xác nhận**: mẫu hình mới hình thành hoặc chưa có đủ bằng chứng cuối phiên; không có vùng mua, mục tiêu hoặc cắt lỗ có thể dùng.
- **Đã xác nhận**: có nến xác nhận và vượt các điều kiện thanh khoản, dữ liệu, biên hồi TP1 tối thiểu 6%, R:R tối thiểu 1,5. Phần trăm và R:R tính từ mép trên vùng mua, trước phí/thuế/trượt giá.
- Không suy ra giá tham chiếu, giá sàn hay thanh khoản thực từ OHLCV. Không cam kết khớp tại mức dừng lỗ. `TP2` để trống nếu không có mục tiêu hợp lệ phía trên TP1.
- Chọn ngưỡng GTGD TB20 trong tab Trading; mặc định là 10 tỷ VND, tính 20 phiên gồm phiên đang xem.
