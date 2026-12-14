# Tracker

Tracker is published as its own GitHub Pages site:

https://kalm-d.github.io/tracker/

## Data

- The Pages site contains code only, no prices. Visitors who are not signed in see an empty screener with two choices: demo data or their own CSV. This is on purpose: the DNSE data is for the owner's personal use and is not republished.
- After the owner signs in, the page reads the private DNSE snapshot through the backend (`apiBase` in `public/deployment-policy.json`).
- The workflow `DNSE personal EOD` refreshes that private snapshot after each closed session. It only fetches when the repository variable `TRACKER_DNSE_EOD_ENABLED` is `true` (off by default). GitHub often starts scheduled runs hours late, so it runs at 16:17, 20:17 and 06:17 Vietnam time, always targets the last closed session, and stops without calling DNSE when that session is already stored. See [docs/dnse-personal-eod.md](docs/dnse-personal-eod.md).
- `public/data/market.json.gz` is the old KBS snapshot (last session 2026-11-09). It is no longer refreshed and is kept for tests and local use. Alpha Stock reads it only when the backend is not in private DNSE mode (`TRACKER_MARKET_PRIVATE_DNSE=true`).
- The trading calendar in `public/shared/trading-calendar-vn.js` covers 2026 only. From 2027-01-01 the job skips (`CALENDAR_UNVERIFIED`) until the 2027 calendar is added from official HOSE/HNX notices.

Standalone deployment is configured through the repository workflow.

## Backtest

Tab Backtest adds historical daily-bar portfolio simulation with shared Tracker formulas, two candidate methods, pivot/next-session entries, cash and settlement accounting, and reproducible exports. Account work is deferred; the Pages tab is public.

Read [Backtest operation, assumptions, data audit and limitations](docs/BACKTEST.md). Run `npm test` on Node >=22. A durable, token-protected single-user runner is provided in `server/`; remote hosting is not preconfigured. No paid service is required for local testing.

## AI Analyst

Trên [web Tracker chính thức](https://kalm-d.github.io/tracker/), chọn **Nghiên cứu AI** hoặc nút **AI** cạnh mã cổ phiếu. Trợ lý mở tại [backend HTTPS](https://tracker-ai-free.onrender.com/#research); mã được chọn sẽ điền sẵn, chưa tự gửi yêu cầu. Xem [hướng dẫn bản tích hợp](docs/ai/OFFICIAL_RELEASE.md).


Bản nâng cấp theo master prompt: [luồng phân tích, cấu hình, kiểm tra và phần cần nghiệm thu](docs/ai/MASTER_PROMPT_UPGRADE.md).

Vnstock miễn phí dành cho cá nhân, học tập và nghiên cứu. Kiểm tra giấy phép và quyền dùng nguồn trước khi tái phân phối hoặc sử dụng thương mại; giữ VNSTOCK_API_KEY trong .env local hoặc Secrets phía server.
