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

## Bổ sung GTGD lô chẵn, không thay nến

Nếu đã có nến trong Tracker nhưng chưa có GTGD, dùng **Trading → Bổ sung GTGD khớp lệnh**. Tệp bổ sung chỉ nằm trong bộ nhớ của tab, không được tải lên server, lưu vào tài khoản hay ghi vào snapshot. Xác nhận nguồn có quyền dùng, rồi chọn CSV UTF-8:

```csv
ticker,exchange,date,value_matched_vnd,matched_volume
```

Dữ liệu phải là khớp lô chẵn, không phải thỏa thuận. Mỗi mã cần đủ 20 dòng cùng ngày/sàn khớp với 20 nến đang xét; giá khớp bình quân phải nằm trong biên nến và khối lượng lô chẵn không vượt khối lượng nến. Nếu nguồn và nến khác cách điều chỉnh hoặc không đối chiếu được, Tracker để trống thay vì sửa đơn vị theo phỏng đoán. Nếu nến đã có GTGD thực cho đủ 20 phiên, Tracker giữ nguyên nguồn ấy. File không chứa dữ liệu dư mua/bán, không thể dùng để nâng mã thiếu sổ lệnh lên “Đã xác nhận”.

### Lấy thử từ DNSE (chạy cục bộ, có quyền Market Data)

`tracker-tools/dnse_matched_turnover.py` là công cụ đọc thử có giới hạn, **không** phải lịch chạy tự động. Chỉ chạy với khóa cá nhân đã được cấp quyền Volume Profile và sau khi kiểm tra hạn mức/chi phí. Khóa chỉ đặt trong biến môi trường cục bộ `DNSE_API_KEY` và `DNSE_API_SECRET`, không nhập vào Tracker, không gửi qua chat hay đính kèm tệp. Không dùng quyền đặt lệnh.

1. Trong **Trading → Bổ sung GTGD khớp lệnh**, nhập mã và bấm **Tải danh sách 20 phiên**. Dùng tệp này làm `sessions.csv` (ba cột `ticker,exchange,date`).
2. Chạy `python tracker-tools/dnse_matched_turnover.py --sessions sessions.csv --output gtgd-lot-chan.csv`.
3. Kiểm tra kết quả đối chiếu của một vài phiên trước khi mở rộng. Nếu tài khoản chưa có quyền, lỗi chữ ký/đơn vị hoặc quá hạn mức, dừng lại; không thay bằng dữ liệu ước tính.

Công cụ lấy một hồ sơ bước giá lô chẵn trên mỗi mã/phiên, tính tổng `giá khớp VND × số cổ phiếu tại từng mức giá` và kiểm tra tổng khối lượng mua/bán/chưa rõ bên chủ động. API tham chiếu: [DNSE Volume Profile](https://developers.dnse.com.vn/docs/dnse/get-volume-profile/). Công cụ chưa được thử bằng khóa thật và không có khả năng xác minh rằng tài khoản hiện tại đã được cấp quyền endpoint này.

### Nhập Excel CafeF (không cần khóa)

Mở **Lịch sử giá** trên CafeF, chọn đúng mã/sàn và khoảng ngày, bấm **Xuất Excel**. Trong Trading chọn **Bổ sung GTGD khớp lệnh**, chọn sàn ghi nhận cho tệp, xác nhận quyền sử dụng rồi chọn file `.xlsx` gốc. Không đổi đuôi hoặc nhập nhầm CSV lô chẵn. Tracker chỉ đọc cột **Khối lượng khớp lệnh** và **Giá trị khớp lệnh**, không cộng thỏa thuận, không tải file lên máy chủ và không thay nến.

Tệp CafeF ghi GTGD làm tròn 0,01 tỷ và không xác định rõ phạm vi lô, nên bảng ghi **CafeF (làm tròn)**, không gắn nhãn G1. Khi so với ngưỡng GTGD TB20, Tracker trừ dự phòng 0,01 tỷ để không cho máy làm tròn quyết định một mã sát ngưỡng. Mỗi mã vẫn cần đủ 20 phiên đối chiếu giá/khối lượng với nến. Excel không xác nhận dư mua cuối phiên và không thay thế nguồn sổ lệnh. Đây là nhập thủ công, không phải kết nối tự động.
