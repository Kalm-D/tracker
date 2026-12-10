# Tracker v2.0.1 · Bản thử giao diện 10/12/2026

**Đây là bản thử riêng, không phải web Tracker chính thức.** Không chứa giá DNSE, khóa, thông tin đăng nhập, hoặc mã Backtest chỉ dành cho tài khoản được cấp quyền. CSV xử lý trên máy của bạn. Demo phải được bật bằng thao tác rõ ràng và có nhãn giả lập. Không tự lấy dữ liệu VNDIRECT: nút chỉ giải thích trạng thái thử nghiệm, chờ xác minh nguồn và quyền sử dụng. Bản thử không sửa lịch DNSE, backend Render hay tài khoản hiện có.

## Cách mở trên Windows

1. Giải nén rồi bấm **START-Tracker-Preview.cmd**. Cần Python 3 (lệnh `py -3` hoặc `python`).
2. Giữ cửa sổ lệnh mở. Nếu trình duyệt không tự mở, sao chép địa chỉ `http://127.0.0.1:...` in trong cửa sổ.
3. Chọn **Dùng demo (giả lập)**, sau đó mở **Research Lab**. Hoặc chọn **Nhập CSV / Data Center** để thử với tệp của bạn.
4. Nhấn Ctrl+C trong cửa sổ lệnh để dừng. Bản thử chỉ lắng nghe trên máy của bạn. Mỗi lần mở có cổng riêng, không dùng chung vùng nhớ trình duyệt với Tracker chính thức.

## Kiểm tra những gì?

- **Giao diện:** nút ẩn theo trạng thái; Playbook trên Market Classic không bị sidebar che, đóng bằng Escape hoặc bấm ngoài; chuông thông báo có thông báo trống; tiêu đề hướng dẫn, trạng thái và các phần thu gọn đồng nhất hơn.
- **Trạng thái dữ liệu:** thanh gọn phía trên, chi tiết mở riêng; thiếu dữ liệu thì có lựa chọn Demo, CSV và giải thích VNDIRECT. Bản cục bộ không nhận mật khẩu Owner. Hành vi xác thực đã thử bằng dữ liệu mô phỏng.
- **Điều hướng:** Desktop có Data Center; mỗi sàn chỉ một nút chọn tệp; tìm mã, VN-Index, chuông giữ ở đầu màn hình desktop; Backtest có ký hiệu mở tab riêng.
- **Research Lab:** nến kéo/phóng, chữ thập, điều khiển phím mũi tên, bật/tắt MA20/50/150/200, khối lượng và trung bình 50 phiên. Pivot, stop và mục tiêu chỉ vẽ từ kết quả sẵn có, không đặt mức giả. Dữ liệu Demo không hiển thị mức rủi ro kỹ thuật.

## Phạm vi mã

`public/index.html` làm điểm nối giao diện; `public/shared/ui-preview-*.{js,css}` bổ sung giao diện; `backtest-access.js` sửa điều hướng, `private-market-ui.js` bổ sung trạng thái và giới hạn thời gian cho preview. `public/vendor/lightweight-charts-5.0.9/` là thư viện biểu đồ kèm LICENSE và NOTICE. Không thay đổi `tracker-engine.js`, thuật toán Screener/Backtest hay công thức điểm. Kiểm thử trình duyệt bằng Chromium, không phải Safari/iPhone thật.
