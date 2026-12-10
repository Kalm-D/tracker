# Nâng cấp kiểm tra chất lượng dữ liệu

## Cờ bước nhảy giá (không tự điều chỉnh)

`detectCorporateActionWarnings` kiểm tra cặp thanh OHLCV có khớp lệnh liên tiếp của mỗi cổ phiếu. Cờ `SUSPECT_UNADJUSTED_SPLIT_OR_DIVIDEND` chỉ báo bước nhảy cần đối chiếu, không xác nhận cổ tức/chia tách và không đồng nghĩa với giao dịch vượt biên. Nguồn có thể sai, thiếu phiên, khác cách điều chỉnh, hoặc sử dụng giá tham chiếu đặc biệt. Không tự sửa giá, đổi đơn vị, xóa thanh giá hay thay đổi định dạng CSV/Backup.

- Ngưỡng kiểm tra minh họa: HOSE 7%, HNX 10%, UPCoM 15%, cộng một điểm phần trăm để giảm nhiễu. Đây không phải công thức trần/sàn pháp lý; cách làm tròn và các trường hợp ngoại lệ có thể khác.
- Với HOSE/HNX dùng giá đóng cửa trước để kiểm tra tính liên tục; với UPCoM chưa có giá bình quân chính thức, dùng cạnh bảo thủ của vùng giá phiên trước. Giá đóng cửa và giá bình quân dùng tính tham chiếu là hai giá khác nhau.
- Bỏ qua cặp khác sàn, cặp qua phiên thiếu/tạm ngừng, thanh không có khớp lệnh, trường hợp chuyển sàn HNX đã biết, và ngoại lệ mã/phiên cung cấp qua tùy chọn `exceptions`. Chỉ thêm ngoại lệ khi có chứng cứ tham chiếu; không mặc định bỏ qua mọi ngày không hưởng quyền.
- Cờ chỉ có ý nghĩa trong cửa sổ lịch sử dùng tính một tín hiệu; người dùng cần đối chiếu thông báo chính thức và loại dữ liệu điều chỉnh của nhà cung cấp. Không có cờ không chứng minh chuỗi đã điều chỉnh đúng.

Nguồn: [HOSE: quy định giao dịch](https://staticfile.hsx.vn/Uploads/News/437a3bc734a845fc853283b0c627a593/20250429_20250429%20-%20HOSE%20-%20Quy%20dinh%20giao%20dich%20dang%20website%20HOSE.pdf#page=6), [HNX: hỏi đáp giao dịch](https://www.gov.hnx.vn/vi-vn/hoi-dap.html), [HNX: biên độ UPCoM](https://hnx.vn/vi-vn/chi-tiet-tin-60002643-0.html), [HNX: tham chiếu UPCoM và điều chỉnh quyền](https://owa.hnx.vn/ftp/PORTALNEW/LEGALS/20200122/QD634_Quy%20che%20To%20chuc%20va%20quan%20ly%20TTGDCK%20chua%20niem%20yet_2019%2009%2024.pdf#page=13).

## Lịch theo năm

`public/shared/trading-calendar-vn.js` là cấu hình thuần dữ liệu tương thích JSON, bọc bằng bộ nối đồng bộ để dùng thống nhất trong Node, trình duyệt và Worker. Không đặt asset dưới `public/data` vì GitHub Pages cố ý không công bố thư mục dữ liệu. Trình duyệt và Worker phải nạp cấu hình trước `data-quality.js`; Node tự tải bằng `require`. Khi thêm năm đã xác minh, điền bản ghi đầy đủ, nâng `activeYear`, cập nhật bằng chứng và chạy kiểm thử chuyển năm. Chỉ ghép các năm đã duyệt liền nhau; năm trống hoặc cấu hình hỏng báo lịch chưa xác minh và không mở cổng EOD.

Giữ nguyên lịch 2026 (bao gồm 24/11), giữ nguyên tạm ngừng riêng nhóm chuyển sàn HNX ngày 24–25/12, chưa mở lịch cổ phiếu 2027. Hồ sơ nguồn: [trading-calendar-review.json](trading-calendar-review.json).
