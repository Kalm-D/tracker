# Kế hoạch giao dịch v1

Nền được duyệt: `b3447ce9c7a64e3946d0db77dc17a1d1ba10aa3b`. Nhánh riêng: `feat/trading-plan-20261207`. Không lấy bản sửa DNSE chưa commit.

## Phạm vi và nguồn logic

- Thẻ trong modal chi tiết mã, dùng được cả lối mở từ Screener, Research Lab và tra cứu mã thiếu dữ liệu. Không thêm tab, chỉ báo, cảnh báo hoặc lệnh.
- Đã đọc `runScreener`, `buildStages`, `openDetail`, `openReferenceDetail`, `marketTiming`, `marketHealth`, `labBody`, Quant Core trong `public/index.html`; `analysis-context.js`; `tracker-engine.js`; `data-quality.js`; `public/backtest/engine.js` và `docs/BACKTEST.md`.
- Tái sử dụng `detectBase`, `detectBreakout`, `avg`, `ma`, `riskStop` của TrackerEngine; `validBar`, `assess`, `clock`, `trading`, `previous` của Data Quality. Không sửa các module này.
- `breakoutPass` cũ bao gồm gần pivot và vượt với volume yếu. Thẻ không coi cờ đó là xác nhận. Risk Engine cũ dùng mục tiêu +15%/+25%; thẻ không dùng các tỷ lệ cố định đó để tuyên bố có mục tiêu giá hợp lý.
- Backtest giữ quy tắc riêng: ứng viên từ các phiên trước, lệnh pivot có thể khớp khi chạm; lệnh close dùng xác nhận phiên trước rồi mở cửa phiên sau. Thẻ này không thay quy tắc khớp, phí/thuế/trượt giá, T+3 hoặc điểm số của Backtest.

## Quy tắc mới, tách khỏi engine

Đầu vào là mã cổ phiếu, OHLCV chuẩn hóa VND/cổ phiếu, phiên `asOf`, metadata nguồn, thời điểm kiểm tra và cấu hình Screener. Không suy đoán đơn vị từ độ lớn giá. Cắt dữ liệu tại `asOf` trước mọi tính toán; không sắp xếp hay thay đổi mảng đầu vào.

Chỉ xác nhận khi Data Quality là FRESH, nguồn có tên, `isDemo === false`, `snapshotKind === EOD`, metadata/mã/phiên phân tích cùng phiên hoàn tất dự kiến. Phiên EOD theo mốc 15:00 Việt Nam của Data Quality hiện có. Chặn dữ liệu cũ, trong phiên, import chưa xác minh EOD, lỗi refresh, sai OHLCV, duplicate, mã không có phiên mới, lịch chưa kiểm chứng. Cần ít nhất max(50, baseDays) + 1 thanh giá và cửa sổ liên tục theo lịch hiện có. D0 theo benchmark riêng lẻ không thay thế freshness theo lịch.

A — Vượt nền: lấy nền/pivot từ dữ liệu kết thúc ở phiên trước bằng `detectBase`. Nền phải pass; đóng cửa phiên trước ≤ pivot; đóng cửa phiên đang xét > pivot; volume > 0 và ≥ `breakVolMultiple × TB50`. TB50 gồm phiên đang xét, đúng cách engine đang dùng; chỉ đọc sau EOD. Ngưỡng mặc định 1,5. Điều kiện chuyển từ dưới sang trên pivot là quy tắc mới để không phát lại sự kiện cũ.

Sau xác nhận, đóng băng pivot và stop của nền trước phiên vượt. B — Kiểm định lại: xét các phiên sau phiên vượt; thấp nhất ≤ pivot ≤ cao nhất và đóng cửa > pivot. Không thêm dung sai phần trăm, chỉ báo hay yêu cầu volume mới. Đóng bằng pivot vẫn chờ. Đóng dưới pivot làm cả hai kịch bản mất hiệu lực; giữ ngày thất bại, không tự phục hồi chỉ vì giá bật lại. Có thể tạo kịch bản mới khi một lần vượt nền mới đủ điều kiện xuất hiện sau ngày thất bại. Stop là mức cắt lỗ giả định riêng, không mô phỏng lệnh intraday.

Chỉ ngày vượt hoặc ngày kiểm định thành công đầu tiên hiện “đã xác nhận”. Những ngày sau hiện “đang chờ”, ghi ngày sự kiện cũ và không phát tín hiệu mới. Gap/thiếu phiên trong cửa sổ làm mất cơ sở nối kịch bản, nên trả thiếu dữ liệu nếu cửa sổ hiện tại chưa liên tục. Đây là quy tắc tối thiểu chưa được đánh giá hiệu quả đầu tư.

## Mức giá và R:R

- Không đủ cơ sở cho bề rộng vùng vào: chỉ hiển thị mốc pivot và giải thích chưa có vùng giá. Không tự thêm biên trên/dưới.
- Vô hiệu: đóng cửa dưới pivot sau vượt nền. Stop từ `riskStop` trên nền phiên trước: max(đáy 20 × 0,99; pivot × 0,93), dự phòng pivot × 0,92 nếu ứng viên không hợp lệ. Stop được tính với giá vào tham chiếu pivot và giữ cố định sau vượt.
- Khi chờ, giá vào giả định bằng pivot; trong phiên xác nhận, bằng đóng cửa phiên đó. Khi thiếu dữ liệu hoặc mất hiệu lực, không có giá vào/R:R.
- Mục tiêu mặc định trống. Người dùng có thể nhập mục tiêu giả định bằng VND, được ghi rõ là do người dùng nhập, không gọi đó là mục tiêu đã được hệ thống xác minh. Không gửi hoặc lưu mục tiêu vào tài khoản/Watchlist; đổi mã/phiên hoặc đóng rồi mở lại sẽ xóa. Refresh cùng mã/phiên giữ giá trị.
- R:R = (mục tiêu − giá vào giả định) / (giá vào giả định − stop), chỉ tính với số hữu hạn, cùng VND và 0 < stop < entry < target. Chưa tính phí, thuế và trượt giá. Ví dụ fixture: mục tiêu 120.000, entry 101.000, stop 95.040 → 3,19:1. Không đảm bảo khớp tại close/pivot.

## Kiểm thử

`node --test tests/trading-plan.test.cjs` kiểm tra đủ/thiếu điều kiện vượt nền, chỉ chạm giá, retest thành công/thất bại/bằng pivot, không phát lại tín hiệu, thiếu/cũ/intraday/import/demo/lỗi refresh/lịch chưa xác minh, thiếu/trùng/sai bar, R:R và đơn vị, cùng phiên nhất quán, tương lai không ảnh hưởng quá khứ, escape nguồn.

Toàn bộ Node suite được chạy với PGlite đã cài ở checkout trước và quyền localhost cho test HTTP. Đối chiếu trước/sau bằng fixture `tests/fixtures/core-baseline.json.gz`: toàn bộ metrics Screener (bao gồm điểm), regime, Market Health/Timing và Backtest hai phương pháp có hash giống nhau. Bộ golden kiểm tra Advanced/Research Lab cũng giữ nguyên.

Kiểm tra trình duyệt Chrome headless trên chính `public/index.html`, chặn request ra ngoài và chỉ nạp dữ liệu giả lập có nhãn rõ. Viewport 1280, 390, 320px: nội dung thẻ không tràn ngang; nhập mục tiêu hợp lệ/không hợp lệ, đổi mã, đóng/mở, chuyển sang phiên mới đều được kiểm tra. Ảnh và log nằm trong bộ bàn giao của chat.

## Tích hợp còn chờ

Không tích hợp nhánh trạng thái phát hành DNSE chưa duyệt. Thẻ dùng chất lượng dữ liệu sẵn có, không coi job thành công là bằng chứng phát hành. Lịch ngoài phạm vi Data Quality đã xác minh tiếp tục bị chặn. Chưa nghiệm thu với dữ liệu Owner/production. Không push, merge hoặc deploy.
