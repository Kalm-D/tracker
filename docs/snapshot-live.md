# Snapshot EOD dự phòng (VNStock + SSI)

Bản này không thay quy tắc lưu trữ DNSE riêng của Owner, công thức Sàng lọc/Trading,
hay bản web hiện hành. **Không có giá thật được commit, upload artifact hay đưa lên
GitHub Pages.** Pages ở chế độ riêng hiện loại toàn bộ thư mục `data/`. File sinh
ra là ứng viên để kiểm định; job xanh không phải là đã phát hành dữ liệu.

## Nguồn và quyền sử dụng

- Bản VNStock mới nhất tìm thấy trong [kho chính thức của Vnstock](https://vnstocks.com/api/packages/vnstock/)
  ngày 11/12/2026 là 6.0.4. Điểm tải PyPI cho `vnstock` không trả gói khi kiểm tra.
  Dùng `tracker-tools/requirements-market-snapshot.txt`, tách khỏi môi trường DNSE.
- Thế hệ 6 [đã bỏ nguồn cũ không cần khoá](https://www.vnstocks.com/docs/vnstock/v6/chuyen-doi/tu-the-he-5).
  Adapter khoá cứng nguồn **SSI FastConnect Market Data**, cần khoá/quyền riêng;
  không tự thử DNSE, VCI, TCBS hoặc đổi endpoint. Chưa kiểm chứng hạn mức, phí hoặc
  quyền trên tài khoản của Tracker.
- [Điều khoản Vnstock](https://www.vnstocks.com/policies/terms) tách quyền chạy
  thư viện khỏi quyền tải, lưu, hiển thị hay phân phối dữ liệu gốc. Kết nối API
  hoặc nhìn được dữ liệu qua một trang không đồng nghĩa được xuất bản toàn thị trường.
- Chưa bật lấy giá thật. Chỉ bật biến bên dưới **sau khi xác nhận quyền của nguồn
  đối với môi trường chạy, phạm vi mã, tần suất và lưu trữ**. Không chia sẻ khóa
  trong Git, frontend hoặc chat. Không bật phương án tính GTGD bằng close × volume.

## Actions và chạy tay

1. Đưa workflow đã duyệt vào nhánh mặc định. Trong **Actions → Tracker VNStock snapshot
   (private candidate)**, chọn **Run workflow**, mặc định giữ **collect = false**.
   Bước này chạy kiểm thử và báo phiên dự kiến, không cần thông tin SSI.
2. Lịch UTC tương ứng 09:17 và 15:12 giờ Việt Nam từ thứ Hai–thứ Sáu để kiểm tra;
   mốc 15:42 mới có thể thu thập (sau [khuyến cáo 15:30 của nguồn](https://www.vnstocks.com/docs/vnstock/v6/thi-truong-market)).
   Lịch nghỉ và năm chưa kiểm chứng đọc trực tiếp từ Tracker. Một lượt chạy lên lịch
   có thể đến muộn và bị bỏ qua. [GitHub Actions không phải luồng real-time](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).
3. Sau khi quyền đã được xác nhận, tạo Actions variable
   `TRACKER_SSI_PRIVATE_COLLECTION_AUTHORIZED=true` và hai Actions secrets Market Data
   `SSI_API_KEY`, `SSI_API_SECRET`. Không dùng lại khoá riêng DNSE. Chọn **collect**
   cho lượt thủ công. Mỗi lượt chỉ báo phiên và độ phủ; file được xóa cuối lượt,
   không gửi vào Pages, Git, artifact hoặc log.
4. Nếu nguồn cho phép lưu cục bộ, dùng Python 3.12+ và Node 22+ ở checkout đã duyệt.
   Thiết lập biến quyền và khoá trên terminal riêng, rồi chạy:

   ```sh
   python -m pip install -r tracker-tools/requirements-market-snapshot.txt
   python tracker-tools/build_market_snapshot.py --manual --collect
   ```

   File hợp lệ ghi nguyên tử trong thư mục đã gitignore
   `work/live-market/market_snapshot.json`, giữ lại bản trước nếu có lỗi.
   Lần đầu cần lịch sử, lần sau chỉ lấy phần mới và một cửa sổ kiểm tra chồng lấn.
   Mã có điều chỉnh lại lịch sử được tải lại cả chuỗi, không ghép hai cơ sở giá.
   Lượt chạy GitHub hosted không có file nền giữa các lượt. Muốn duy trì bộ đệm
   hoặc phát hành tự động cần thích ứng nhà cung cấp và đích lưu trữ đã được cấp quyền;
   không dùng Actions cache hay artifact của repo công khai để lưu bản riêng.

## Hợp đồng và giới hạn

- `schema=tracker-market-snapshot/1`, `kind=EOD`, `asOf` là ngày phiên đóng,
  `updatedAt` là thời điểm tạo file UTC; không phải thời điểm giao dịch cuối.
  `source=vnstock:ssi`. `coverage.expected` là số cổ phiếu trong danh mục,
  `coverage.complete` là số có nến phiên đó, không đếm VNINDEX.
- Hàng gồm `ticker, exchange, date, open, high, low, close, volume`. Đơn vị giá
  cổ phiếu VND, chỉ số điểm, khối lượng cổ phiếu; không khẳng định khối lượng
  khớp lô chẵn hay GTGD khớp. OHLC theo giá đã điều chỉnh của thư viện; không dùng
  thay cho giá khớp hiện tại hay trộn với nến raw. Nến nguồn đánh dấu partial không
  vào snapshot.
- `reference` (nếu có) lấy riêng từ [bảng giá tham chiếu SSI cùng ngày](https://www.vnstocks.com/docs/vnstock/v6/tham-chieu-reference).
  SSI qua SDK 6.0.4 xác định được sàn nhưng không trả riêng bảng lô chẵn/lẻ;
  không tuyên bố phạm vi G1 khi trường này trống.
  `closeChangePct` là biến động giữa hai giá **đóng cửa điều chỉnh**; không lấy
  nó làm % thay đổi so với giá tham chiếu vì nến này không chứng minh giá đóng cửa raw.
- Tối đa 252 nến/mã; cần ít nhất 210 nến VNINDEX và chỉ số có phiên trùng ngày.
  Cần tối thiểu 1.000 cổ phiếu trong danh mục đủ ba sàn, độ phủ phiên mới ít nhất 95%.
  Mã không có giao dịch có thể không có nến; không giả lập dữ liệu còn thiếu.
- SSI vẫn cần ít nhất một yêu cầu mỗi mã và giới hạn riêng của tài khoản. Với
  1.500 mã và khoảng nghỉ 3,6 giây/yêu cầu, lượt đầu cần ít nhất 90 phút chưa kể
  lỗi mạng. Tham số này không thể hạ dưới 3,6 giây. Nên tăng nếu nhà cung cấp yêu cầu.
  Không có cam kết cập nhật toàn thị trường mỗi 5 phút hay 15–30 giây từ workflow này.
  Chế độ trong phiên dùng riêng nguồn được cấp quyền và giới hạn theo mã.
- File này không được tự đưa lên GitHub Pages hiện tại. Chỉ xem preview bằng fixture;
  muốn bật bản phát hành cùng origin cần nguồn cho phép tái phân phối và thay đổi
  policy đã duyệt; nếu chỉ cấp quyền cá nhân, dùng đích xác thực riêng.
