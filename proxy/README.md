# Tracker · Cloudflare Worker Free (mẫu, mặc định tắt)

Worker mở hai route dữ liệu chỉ đọc và chỉ gọi HTTPS host/path cố định do Owner đặt. Nó không tự mua/cấp quyền nguồn và không chuyển tiếp Cookie, Authorization hoặc URL tùy ý từ trình duyệt. Worker giới hạn danh sách mã, khung thời gian, kích thước phản hồi, không theo redirect, trả lỗi có CORS cho đúng xuất xứ và giữ `Retry-After` khi nguồn trả 429.

## Quyền dữ liệu và giới hạn

- Đừng gắn `dchart-api.vndirect.com.vn/dchart/history` làm nguồn mặc định. Việc mở được chart/URL không chứng minh có quyền tự động gọi, chuyển tiếp hoặc tái phân phối. Cần xác nhận với nhà cung cấp về API, hạn mức, độ trễ, dữ liệu quyền cá nhân/công khai và điều chỉnh giá trước khi kết nối. [Điều khoản VNDIRECT](https://www.vndirect.com.vn/dieu-khoan-su-dung/).
- CORS chỉ là quy tắc trình duyệt, không phải đăng nhập. Với quyền sử dụng riêng, luôn dùng chế độ `private-access` và bật Cloudflare Access cho **mọi** route/hostname/preview có thể gọi Worker; Worker tự đối chiếu Access audience và email Owner trên ngữ cảnh đã xác thực. Không dùng trong chế độ `licensed-public` để bọc dữ liệu DNSE hoặc dữ liệu cá nhân/mật; luồng DNSE riêng của Tracker không đổi.
- [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) có 100.000 lượt gọi/ngày theo tài khoản, 10 ms CPU/lượt HTTP và 50 lần gọi ra ngoài/lượt. Điều đó không làm nguồn cung cấp miễn phí hay đảm bảo toàn thị trường 15–30 giây. Không tăng tần suất khi nhận 429. Nên chọn nhà cung cấp có bảng quote batch và đo timestamp, độ phủ, quota thực tế.
- Worker là lớp vận chuyển, không phải bộ chuyển đổi dữ liệu của VNDIRECT/DNSE. Nguồn phải cung cấp trực tiếp hợp đồng bên dưới hoặc có adapter riêng được phép chạy. Không dùng giá nến đóng cửa để tự suy ra tham chiếu, GTGD thật hoặc giá/khối lượng khớp lệnh.

## Triển khai sau khi đã xác nhận nguồn

1. Chạy `node --test tests/live-worker.test.cjs` ở repo. Từ `proxy/`, dùng [Wrangler](https://developers.cloudflare.com/workers/wrangler/install-and-update/): `npx wrangler login` rồi `npx wrangler deploy` để tạo Worker **chưa có nguồn**; cấu hình trong tệp mẫu chưa đủ để Worker chuyển tiếp request.
2. Bật [Cloudflare Access cho Worker](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) và chỉ cho email Owner. Bật tùy chọn [bypass riêng cho OPTIONS](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/cors/) nếu dùng preflight; GET vẫn bắt buộc đăng nhập và đúng người. Không tạo Access policy bypass dữ liệu.
3. Trong **Workers & Pages → Worker → Settings → Variables and Secrets**, đặt:
   - `TRACKER_ACCESS_MODE=private-access`; `TRACKER_ACCESS_AUD` là audience tag của ứng dụng, `TRACKER_OWNER_EMAIL` là email Owner (đặt kiểu Secret).
   - `TRACKER_ORIGIN=https://kalm-d.github.io` (không thêm `/tracker/` hoặc dấu gạch cuối nếu dùng GitHub Pages); Preview cần origin riêng.
   - `TRACKER_PROVIDER` là nhãn nguồn đã xác minh; `TRACKER_LICENSE_REFERENCE` là mã ghi nhận quyền dùng, không nhập tài liệu hoặc thông tin riêng trong giá trị.
   - `TRACKER_HISTORY_ENDPOINT` là URL HTTPS đầy đủ tới **một** route OHLCV hợp lệ, không có query. `TRACKER_QUOTES_ENDPOINT` tương tự cho batch giá (không có nguồn quote thì bỏ trống).
   - Nếu adapter hợp lệ yêu cầu Bearer token, dùng Secret `TRACKER_UPSTREAM_TOKEN`; không đưa token vào GitHub, Pages, URL, tệp Wrangler hay ô Cài đặt. Không dùng DNSE API Secret ở đây.
4. Mở URL Worker và đăng nhập Access, sau đó dán URL gốc của Worker vào **Cài đặt → Proxy URL** và dùng **Làm mới ngay**. Nếu trình duyệt chặn cookie chéo site từ GitHub Pages, dùng các hostname cùng site nếu đã có tên miền phù hợp hoặc giữ snapshot/CSV/DNSE riêng; không tắt Access để sửa CORS.
5. Chỉ cân nhắc `licensed-public` **sau khi nguồn cho phép tái phân phối công khai**, không dùng dữ liệu riêng; binding `TRACKER_RATE` bắt buộc, cấu hình [Rate Limiting API](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) theo hạn mức nguồn. Binding hạn chế theo IP và vùng edge, không thay thế quota toàn cục của nhà cung cấp.

## Hợp đồng adapter đã được cấp quyền

- `GET /v1/bars?symbol=MSR&exchange=UPCOM&resolution=5&from=<unix>&to=<unix>`. Khung `1`, `5`, `15`, `60`, `D` (phút, trừ `D` = 1 ngày; Worker cũng nhận `1D` nếu adapter dùng thống nhất ký hiệu đó); tối đa lần lượt 7/30/90/365/1100 ngày và 1.600 nến, cắt số ngày/khối lượng dữ liệu ngay phía nguồn. Một nến có thể đang hình thành; không dùng làm nến cuối ngày đã xác nhận. Phản hồi:
  `{"priceUnit":"VND","volumeUnit":"shares","symbol":"MSR","exchange":"UPCOM","resolution":"5","bars":[{"time":1796966400,"open":10000,"high":10500,"low":9900,"close":10300,"volume":2010}]}`.
- `GET /v1/quotes?symbols=UPCOM:MSR,HOSE:FPT,INDEX:VNINDEX` (tối đa 50 mã). Phản hồi:
  `{"priceUnit":"VND","volumeUnit":"shares","quotes":[{"symbol":"MSR","exchange":"UPCOM","time":1796966400,"price":10300,"volume":2010,"reference":10100}]}`.
  `time` là thời điểm báo giá thật, UTC epoch giây; `volume` là khối lượng cộng dồn trong phiên theo định nghĩa nguồn. Bỏ trường `reference` nếu nguồn không xác nhận, bỏ mã không có. Dùng `INDEX:VNINDEX` chỉ khi nguồn thực sự liên kết mã đó, giá chỉ số tính bằng điểm (trường đơn vị VND áp dụng cho cổ phiếu, không đổi điểm chỉ số sang tiền).
- Đầu ra Worker giữ cấu trúc trên và bổ sung `source`. Ví dụ chỉ là số giả lập. Tệp mẫu không tự bật Proxy, không chứa dữ liệu hoặc khóa thật.
