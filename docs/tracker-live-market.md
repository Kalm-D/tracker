# Tracker Quant · Bản thử giá trong phiên

## Chạy thử, không thay bản chính
```sh
npm ci
node tools/prepare-pages.cjs work/live-market-preview
python -m http.server 8080 --directory work/live-market-preview
```
Mở `http://localhost:8080`. Chọn **Cài đặt → Hiển thị & dữ liệu → Dữ liệu giá trong phiên**. Phần này mặc định tắt và không cần đăng nhập để thử CSV/demo. Để thử nguồn thật, làm theo [hướng dẫn Worker](../proxy/README.md) và dùng nguồn đã cấp quyền. Không nhập API key/secret vào Tracker. Nếu dùng bản preview với Access, cấu hình origin đúng với preview đang chạy; origin khác localhost phải chạy HTTPS.

- **Sàng lọc, Trading, Theo dõi, Thị trường và Research Lab**: giá/KL trong phiên hiện riêng cạnh giá EOD khi mã có phản hồi. Mỗi lượt tối đa 50 mã đang hiển thị, ưu tiên mã mở biểu đồ; thay trang sẽ xem được mã khác nếu quyền nguồn bao phủ. Đây không phải stream 24/7 cho toàn bộ mã; không tải hàng nghìn mã mỗi 25 giây.
- **Polling**: khoảng 25 giây, chỉ bật khi tab đang hiển thị, auto bật và đúng phiên theo lịch đã kiểm chứng của Việt Nam (nghỉ trưa, cuối tuần, ngày nghỉ; tạm dừng với lịch chưa xác minh). Đóng nến/volume dùng timestamp nguồn, không lấy thời gian fetch làm thời gian giao dịch. Khi mạng lỗi/429, giữ dữ liệu đã nạp; nguồn gặp lỗi lùi nhịp và tôn trọng Retry-After. Giá quá 2 phút được ghi trễ. Không gọi giá mới khi bật demo.
- **Biểu đồ nhiều khung**: giá nến Nhật và KL riêng, 1m/5m/15m/1H/1D, dựa trên bundle Lightweight Charts 5.0.9. Chart ngày hiện hữu không bị thay. Nến trong phiên có thể chưa kết thúc. Không tính lại xếp hạng, bộ lọc Trading, giá vào lệnh hay cảnh báo EOD từ live; không hợp nhất hai nguồn trên cùng một chuỗi nến. Với nút **TradingView**, trình duyệt tải widget độc lập, có thể trễ hoặc không hỗ trợ một số mã; không chuyển dữ liệu cá nhân hoặc dùng widget làm nguồn cho bộ lọc.
- **Độ ưu tiên**: Worker đã cấu hình → kết nối DNSE Live do máy chủ xác nhận, chỉ cho Owner → giá nền hợp lệ (DNSE EOD hoặc snapshot được phép) → dữ liệu CSV/local đã dùng → demo chỉ khi người dùng chọn. Không tự ghi giá riêng ra LocalStorage hoặc đổi demo thành giá thật. LocalStorage chỉ lưu URL Proxy và công tắc; Worker nhận danh sách mã được yêu cầu, không nhận phiên DNSE, nội dung CSV, tài khoản môi giới hoặc lịch sử riêng.

## GitHub Actions và snapshot
[Xem cách thử collector Vnstock/SSI](snapshot-live.md). **Actions → Tracker VNStock snapshot (private candidate) → Run workflow** sau khi workflow vào nhánh mặc định, để `collect=false` cho kiểm tra khô. Các lượt kiểm tra 09:17 và 15:12 VN không công bố giá. Lượt 15:42 chỉ tạo ứng viên EOD nếu thực sự có quyền, khóa nguồn và cấu hình; dữ liệu riêng bị xóa khỏi runner, không push, không upload. Dùng lịch này không bảo đảm cập nhật 5 phút; [GitHub có thể hoãn hoặc bỏ lượt lịch](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

Frontend có trình đọc cùng origin `./data/market_snapshot.json`, chỉ bật bằng `window.TRACKER_ALLOW_LICENSED_SNAPSHOT=true` tại đầu HTML **của bản host riêng đã được duyệt**, không phải bản Pages chính đang cấm dữ liệu công khai. Bản chính tiếp tục loại `public/data` khỏi Pages và không thử đọc snapshot công khai. Không mở cờ hoặc đẩy dữ liệu chỉ vì endpoint hiện đọc được.

## DNSE Live cho phiên Owner (tùy chọn, mặc định tắt)
Đăng nhập Tracker không tự cấp quyền DNSE WebSocket/Market Data. Giữ kết nối DNSE và khóa thật trong một dịch vụ thu dữ liệu riêng đã có cấp quyền; dịch vụ này phải triển khai hai endpoint V1 như trong [hợp đồng Worker](../proxy/README.md), trả nhãn và đơn vị nhất quán. Nguồn phù hợp là API/WebSocket chính thức với quyền nhận dữ liệu, quota và điều khoản đã xác minh. Xem [tài liệu DNSE Market Data](https://developers.dnse.com.vn/docs/guide/market-data/connect/). Relay nên đọc từ bộ đệm quote WebSocket, không gọi REST từng mã mỗi 25 giây. Bản này không tự thiết lập kết nối websocket hoặc cấp khóa DNSE.

Với backend Tracker trong chế độ DNSE riêng, chỉ sau khi xác nhận quyền chuyển dữ liệu qua relay và kiểm tra bằng fixture:
1. Đặt `TRACKER_DNSE_LIVE_RELAY_ORIGIN` là origin HTTPS **của relay riêng** đang chạy, không có đường dẫn.
2. Đặt secret `TRACKER_DNSE_LIVE_RELAY_TOKEN` riêng dùng cho relay, không phải khóa API DNSE.
3. Bật `TRACKER_DNSE_LIVE_RELAY_AUTHORIZED=true` rồi deploy backend. Chỉ phiên Owner hợp lệ nhận được capability và gọi được `market/intraday/bars` / `market/intraday/quotes`. Khi chưa cấu hình hoặc nguồn lỗi, phiên DNSE EOD và nhập CSV vẫn như cũ.
4. Dùng **Làm mới ngay** kiểm tra một mã có giao dịch và timestamp trước, sau đó kiểm tra một mã mỗi sàn, VN-Index, nghỉ trưa và 429. Đo độ trễ và độ phủ thực tế trước khi gọi là realtime.

## Kiểm thử và các tệp
- `public/shared/tracker-market-live{,-ui}.js` và CSS: schema, đồng hồ phiên, fallback, cài đặt và lớp hiển thị. `tracker-live-chart.*`: biểu đồ nhiều khung. `public/index.html` và Trading UI nối các điểm mở.
- `server/ai/dnse-live-relay.cjs`, ai server và private UI: kết nối read-only cho Owner, không đụng khóa DNSE hiện hữu.
- `.github/workflows/update-market-data.yml` và `tracker-tools/build_market_snapshot.py`: lịch thử, ứng viên EOD. `proxy/`: mẫu Cloudflare.
- `npm test`; `python -m unittest discover -s tests -p test_market_snapshot.py`; `node tools/check-personal-pages.cjs`; `CHROME_PATH=/path/to/chromium node tests/market-live.browser.cjs work/live-market-preview`; `CHROME_PATH=/path/to/chromium node tests/live-chart.browser.cjs`. Kiểm thử browser dùng fixture giả lập, không dùng số liệu/phiên thật.
