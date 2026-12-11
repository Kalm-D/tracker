# Giá toàn bộ cổ phiếu trên Tracker (DNSE, dùng riêng)
Hợp đồng dùng REST công khai có xác thực: danh mục phân trang ST theo STO/STX/UPX,
khớp gần nhất G1 để khởi tạo, và nến của mã đang mở. Sau khởi tạo lắng nghe một kênh
tick G1 cho mỗi mã và một stream VN-Index. Không mở bốn stream nến cho từng mã.
Giới hạn tài liệu: tối đa 10 kết nối mỗi người dùng, 200 streams mỗi kết nối.
Giữ giới hạn tổng 1.999 mã + VN-Index và báo số mã vượt, không tự tăng quota.
Mỗi lượt trình duyệt đọc chung một bảng giá từ localhost; không quét từng mã từ frontend.
Mỗi mã ghi giờ khớp nguồn. Mã chưa giao dịch/không có bản tin không có giá live.
Chỉ tab web HTTPS đã ghép nối và được cấp quyền loopback nhận dữ liệu.
Kiểm thử dùng 1.800 mã giả lập để kiểm tra phân nhóm và độ phủ, không xác minh quyền
hoặc giới hạn thực tế trên khóa người dùng. Cần đối chiếu danh mục, số luồng và giờ khớp
trong phiên thật trước khi công bố kết quả toàn thị trường.
