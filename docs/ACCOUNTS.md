# Tài khoản Tracker: một lần đăng nhập, Watchlist đồng bộ, đổi mật khẩu Owner

Áp dụng cho bản web DNSE riêng (Pages `kalm-d.github.io/tracker` dùng máy chủ `tracker-ai-free.onrender.com`).
Không có khóa hay secret nào trong mã Pages. Mọi thứ dưới đây chỉ có hiệu lực sau khi máy chủ Render chạy bản mới.

## 1. Một lần đăng nhập cho Backtest

- Đăng nhập Owner một lần trên trang Pages.
- Bấm **Backtest** (hoặc **Backtest mã này** trong Chi tiết mã): Pages xin máy chủ một mã chuyển phiên dùng một lần, sống 60 giây,
  rồi mở tab máy chủ với mã đó trong phần `#` của địa chỉ (phần này không gửi lên máy chủ và bị xóa khỏi thanh địa chỉ ngay).
- Tab máy chủ đổi mã lấy phiên đăng nhập của chính nó. Mã chỉ đổi được trên trang của máy chủ (cùng origin), một lần.
- Nếu chưa đăng nhập ở Pages hoặc mã hết hạn, tab mở như cũ và hỏi mật khẩu.

## 2. Đồng bộ Watchlist giữa các thiết bị (mặc định tắt)

Máy chủ lưu Watchlist theo tài khoản ở `watchlists/<tài khoản>.json` cạnh dữ liệu tài khoản trong Supabase.
Trình duyệt chỉ gửi thao tác thêm/bỏ mã, nên hai thiết bị không ghi đè nhau. Lần đầu trên mỗi thiết bị, danh sách trên máy được gộp vào danh sách chung.

Bật theo đúng thứ tự (làm ngược sẽ làm hỏng phiên ghi cloud và máy chủ dừng nhận việc):

1. Supabase → SQL Editor → chạy nguyên tệp `supabase/migrations/20261214120000_tracker_watchlist_sync.sql` (chạy lại nhiều lần vẫn an toàn).
2. Render → dịch vụ `tracker-ai-free` → Environment → thêm `TRACKER_WATCHLIST_SYNC` = `true` → Save.
3. Render → Manual Deploy → Deploy latest commit.

Tắt: đặt `TRACKER_WATCHLIST_SYNC` khác `true` rồi deploy lại. Watchlist trên từng máy vẫn giữ nguyên.

## 3. Đổi mật khẩu Owner (khi quên)

Mật khẩu Owner chỉ nằm ở máy chủ dưới dạng hash trong biến `TRACKER_AI_PASSWORD_HASH`; trang web không đổi được.

1. Trên máy có mã nguồn Tracker và Node 22: `node tools/owner-password-hash.cjs`, nhập mật khẩu mới hai lần (không hiển thị).
2. Sao chép dòng hash in ra.
3. Render → `tracker-ai-free` → Environment → sửa `TRACKER_AI_PASSWORD_HASH` = dòng hash → Save, rồi deploy lại nếu Render không tự khởi động lại.

Mọi phiên đăng nhập cũ hết hiệu lực ngay khi hash đổi. Công cụ không ghi file và không gửi mật khẩu đi đâu.
Mật khẩu của tài khoản Admin/User do Owner đặt lại qua API tài khoản; không có đăng ký công khai.
