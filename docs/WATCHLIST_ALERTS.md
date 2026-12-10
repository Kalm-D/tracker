# Cảnh báo Watchlist cuối ngày — bản đầu

Nền: b3447ce + bản DNSE chưa commit đã được người dùng duyệt; sao chép thành commit cục bộ 36ffad7. Không lấy bản Kế hoạch giao dịch chưa commit. Bản gốc giữ nguyên. Nhánh: feat/watchlist-alerts-20261208.

## Kiểm tra trước khi sửa

- Watchlist ở localStorage, khóa trackerWatchlist.account.<id>; metadata cũng phân vùng theo tài khoản. Khi chưa có danh tính dùng khóa cũ riêng; không di chuyển khóa cũ vào cảnh báo.
- tracker-session đổi Watchlist và metadata. Cảnh báo yêu cầu owner hoặc UUID hợp lệ, không dùng vùng lưu vô danh.
- SharedMarketData kiểm OHLCV, phiên, VNINDEX, SHA-256. AutomaticData đối chiếu manifest, EOD, nguồn và hash; lỗi tải giữ bản cũ với refreshError. DataQuality.assess dùng lịch đã kiểm chứng, giờ Việt Nam và phiên hoàn tất dự kiến. Bản DNSE bổ sung trạng thái phát hành, lỗi job và giới hạn lịch.

## Hành vi

- Thêm/sửa/tạm dừng/tiếp tục/xóa điều kiện trong Watchlist. Ba loại so sánh bao gồm dấu bằng: close >= ngưỡng; close <= ngưỡng; low <= ngưỡng <= high. Loại biên độ không xác nhận đã giao dịch tại mức giá.
- Chỉ xét snapshot thật isDemo=false, EOD, hash hợp lệ, đã kiểm định không có bar lỗi; đánh giá độ mới lại ở mỗi lần kiểm tra. Chặn refreshError, job FAILED, phiên thiếu/cũ/chưa đóng, lịch chưa kiểm chứng, mã sai phiên hoặc bar sai OHLCV. Trạng thái từ chối hiển thị lý do; không tiến trạng thái đã quan sát.
- Không phải giá trực tiếp. Kiểm tra khi dữ liệu cập nhật, đổi tài khoản, trở lại tab, thao tác người dùng và mỗi phút khi trang có cơ hội chạy. Trình duyệt có thể trì hoãn timer; không hứa báo khi đóng web.
- Phiên hợp lệ đầu đã thỏa: phân biệt ngay khi tạo/sửa (cùng phiên ghi nhận lúc tạo) và lần kiểm tra đầu khi trước đó chưa có dữ liệu. Không coi cả hai là chuyển trạng thái mới.
- Một lần khi trạng thái đã quan sát chuyển false -> true. Vẫn true không báo nữa. Kích hoạt lại sau phiên mới hợp lệ false rồi phiên sau true. Không suy đoán các phiên bị bỏ lỡ khi đóng web.
- Sửa điều kiện hoặc tiếp tục sau tạm dừng tăng revision và bắt đầu lượt theo dõi mới. Cùng phiên không đánh giá lại trong cùng revision, kể cả snapshot được sửa lại. Xóa điều kiện giữ lịch sử cũ; tạo lại là điều kiện mới.
- Rời Watchlist: giữ cấu hình nhưng không xét; UI ghi lý do. Nhập cấu hình không tự thêm mã vào Watchlist.
- IndexedDB tracker_account_alerts_v1, object store accounts, khóa tài khoản. Transaction readwrite đọc/sửa/ghi nguyên tử trên cùng store, tuần tự hóa giữa các tab. ID sự kiện gồm rule ID + revision + phiên; điều kiện trùng theo mã/loại/ngưỡng bị chặn. Mỗi bản ghi lưu phiên, mã, loại, ngưỡng, close/low/high và loại ghi nhận.
- Chỉ báo đã lưu sau transaction hoàn tất. Lỗi lưu hiển thị rõ; form được giữ để thử lại. Hai tab cập nhật UI ở lần kiểm tra kế tiếp (tối đa khoảng một phút khi timer được chạy).

## Sao lưu

Trong Watchlist: Xuất/Nhập cấu hình cảnh báo, dùng cùng lúc với Backup JSON của Settings. Đây là tệp cấu hình riêng, không phải thay thế Backup cũ. Schema tracker-alert-config phiên bản 1; tối đa 1 MB/1.000 điều kiện mỗi tệp. Kiểm kiểu dữ liệu, giá dương hữu hạn, mã, loại và paused; từ chối phiên bản lạ và bản trùng có paused mâu thuẫn. Nhập mang tính hợp nhất: bỏ qua điều kiện đã có, không ghi đè trạng thái của nó. Điều kiện mới bắt đầu theo dõi từ dữ liệu được kiểm tra sau khi nhập.

Chỉ xuất ticker/type/threshold/paused; không xuất danh tính, khóa, cookie, dữ liệu giá DNSE, lịch sử hay snapshot. Không tự nhập Watchlist cũ. Dữ liệu cục bộ có thể mất khi xóa dữ liệu trình duyệt; nên lưu cả hai tệp backup. Không đồng bộ đa thiết bị.

## Phạm vi thay đổi

public/index.html chỉ nạp ba tài nguyên mới. Không sửa công thức Screener/Backtest hay loader DNSE. Các file mới: public/shared/watchlist-alerts.js, watchlist-alerts-ui.js, watchlist-alerts.css; tests/watchlist-alerts.test.cjs; tài liệu này. Test trình duyệt: tests/watchlist-alerts.browser.cjs, chạy riêng bằng node; cấu hình PLAYWRIGHT_TEST_MODULE, CHROME_PATH và ALERT_TEST_OUTPUT nếu cần. Dùng fixture giả lập và chặn toàn bộ mạng ngoài tracker.test.

## Nếu muốn báo khi đóng web

Cần backend lưu quy tắc theo tài khoản và quyền truy cập, bộ xử lý phiên EOD sau kiểm định, lịch chạy/queue, giao dịch và khóa duy nhất chống lặp, lịch sử kiểm tra, retry/outbox và kênh gửi được người dùng đồng ý. Đồng bộ đa thiết bị cần API và kiểm soát quyền. Bản này không thêm backend, Telegram, service worker, đăng ký push, dịch vụ trả phí hoặc gửi thông báo ngoài Tracker.
