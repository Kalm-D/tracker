# Tracker chính thức và bộ DNSE trên Windows
Bản website công khai không chứa API key, Secret, bảng giá, nến hoặc lịch sử riêng từ DNSE.
Để hiển thị giá riêng trên Windows, bộ companion giữ khóa trong tiến trình Node.js và
kết nối duy nhất tới DNSE chính thức. Chạy gói Windows, bấm **Mở Tracker chính thức**,
rồi bấm **Kết nối DNSE** và cấp quyền loopback trong Chrome nếu được hỏi.
Chỉ tab đã ghép nối với tiến trình trên chính máy đó nhận giá. Giữ cửa sổ lệnh mở.
Host, origin, route, phương thức và mã ghép nối ngẫu nhiên đều được kiểm tra.
Mã ghép nối không phải khóa DNSE; nó chỉ ở bộ nhớ và trao đổi bằng postMessage với origin chính thức.
Giá DNSE trên máy không được gửi lại cho server Tracker, không dùng để tính lại bộ lọc hoặc giao dịch.
Bản thử chỉ có FPT, MSR và MBS nếu DNSE gửi bản tin. Nến tích lũy từ khi kết nối.
Phiên EOD, CSV, demo và chế độ DNSE của Owner không thay đổi.

Nguồn giao thức: https://developers.dnse.com.vn/docs/guide/market-data/connect/
Hướng dẫn quyền trình duyệt: https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access
