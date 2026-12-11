"""Produce a validated EOD candidate for an explicitly authorized SSI Market Data account."""
import argparse
import contextlib
from datetime import date, datetime, timedelta, timezone
from importlib.metadata import version
import json
import logging
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "work/live-market/market_snapshot.json"
VN = ZoneInfo("Asia/Ho_Chi_Minh")
SCHEMA = "tracker-market-snapshot/1"
SOURCE = "vnstock:ssi"
PRICE_BASIS = "provider-adjusted"
VENUES = {"HOSE", "HNX", "UPCOM"}
BAR_FIELDS = ("open", "high", "low", "close", "volume")
KEEP = 252
MAX_BYTES = 64 * 1024 * 1024


class SnapshotError(RuntimeError):
    """Safe failure message (no source response bodies or credentials)."""


def market_plan(now):
    local = now.astimezone(VN)
    clock = min(local, local.replace(hour=14, minute=59, second=59)) if local.hour * 60 + local.minute < 930 else local
    binary = shutil.which("node")
    if not binary:
        raise SnapshotError("NODE_FOR_TRACKER_CALENDAR_REQUIRED")
    js = """
const Q=require(process.argv[1]), now=new Date(process.argv[2]), c=Q.clock(now);
const a=Q.assess({asOf:c.expectedSession, isDemo:false, snapshotKind:'EOD'}, now);
console.log(JSON.stringify({verified:!a.reasonCodes.includes('CALENDAR_UNVERIFIED'),
  calendarVersion:Q.CALENDAR.version, today:c.today, expected:c.expectedSession,
  tradingDay:Q.trading(c.today)}));
"""
    result = subprocess.run([binary, "-e", js, str(ROOT / "public/shared/data-quality.js"), clock.isoformat()],
                            capture_output=True, text=True, timeout=10, check=True)
    c = json.loads(result.stdout)
    return {**c, "sessionWindow": 540 <= local.hour * 60 + local.minute <= 915,
            "permittedFetchWindow": c["tradingDay"] and 540 <= local.hour * 60 + local.minute <= 945}


def normalize_exchange(value):
    v = str(value).upper().strip()
    return "HOSE" if v == "HSX" else v


def parse_universe(records, minimum=1000):
    assets = {}
    for r in records:
        if str(r.get("type")) != "stock":
            continue
        ticker, venue = str(r.get("symbol")).upper(), normalize_exchange(r.get("exchange"))
        if not re.fullmatch(r"[A-Z0-9]{3}", ticker) or venue not in VENUES:
            raise SnapshotError("DIRECTORY_INVALID_STOCK")
        if ticker in assets:
            raise SnapshotError("DIRECTORY_DUPLICATE_STOCK")
        sector = str(r.get("icb_name"))
        assets[ticker] = (venue, "" if sector in {"nan", "<NA>", "None"} else sector[:100])
    if len(assets) < minimum or {v for v, _ in assets.values()} != VENUES:
        raise SnapshotError("DIRECTORY_COVERAGE_TOO_SMALL")
    return {**assets, "VNINDEX": ("INDEX", "")}


def number(v):
    try:
        x = float(v)
    except (TypeError, ValueError, OverflowError) as error:
        raise SnapshotError("OHLCV_NON_NUMERIC") from error
    if not math.isfinite(x):
        raise SnapshotError("OHLCV_NON_FINITE")
    return x


def bar_date(value):
    if hasattr(value, "tzinfo") and value.tzinfo is not None:
        return value.astimezone(VN).date().isoformat()
    raw = str(value)
    day = date.fromisoformat(raw[:10]).isoformat()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
        raise SnapshotError("OHLCV_BAD_DATE")
    return day


def valid_bar(prices):
    o, h, l, c, v = (prices[k] for k in BAR_FIELDS)
    return l > 0 and l <= min(o, c) <= max(o, c) <= h and 0 <= v < 2**53 and v.is_integer()


def normalize_bars(records, ticker, venue, sector, start, end, partial=False):
    # SDK's compat=v6 stock OHLC unit = thousands VND, index OHLC = points, volume = shares.
    scale = 1 if ticker == "VNINDEX" else 1000
    rows = {}
    for rec in records:
        try:
            day = bar_date(rec.get("time"))
        except (TypeError, ValueError, OverflowError) as error:
            raise SnapshotError("OHLCV_BAD_DATE") from error
        if not start <= day <= end or day in rows or date.fromisoformat(day).weekday() >= 5:
            raise SnapshotError("OHLCV_DATE_WINDOW_OR_DUPLICATE")
        prices = {k: number(rec.get(k)) * (scale if k != "volume" else 1) for k in BAR_FIELDS}
        if not valid_bar(prices):
            raise SnapshotError("OHLCV_INVARIANT")
        # Finite values only. Exact integer volume avoids truncation/mixing with lots.
        clean = {k: int(v) if v.is_integer() else round(v, 6) for k, v in prices.items()}
        row = dict(ticker=ticker, exchange=venue, date=day, **clean)
        if sector:
            row["sector"] = sector
        rows[day] = row
    if partial and rows:
        del rows[max(rows)]
    return rows


def normalize_reference(records, universe, end):
    values = {}
    for rec in records:
        ticker = str(rec.get("symbol")).upper()
        if ticker not in universe or ticker == "VNINDEX":
            continue  # E.g. ETF not included in the common stock universe.
        # The SSI 6.0.4 manifest maps raw `board` to exchange; it supplies no separate board property.
        # Accept absent board only as a published exchange reference, not as certifying G1/lot scope.
        if (bar_date(rec.get("trading_date")) != end or normalize_exchange(rec.get("exchange")) != universe[ticker][0]
                or str(rec.get("board")) not in {"G1", "None", "nan", "<NA>", ""} or ticker in values):
            raise SnapshotError("SSI_REFERENCE_SCOPE_OR_DUPLICATE")
        value = number(rec.get("reference_price")) * 1000  # compat=v6 equity prices are in thousand VND
        if value <= 0 or not math.isclose(value, round(value), rel_tol=0, abs_tol=0.000001):
            raise SnapshotError("SSI_REFERENCE_UNIT_OR_NON_POSITIVE")
        values[ticker] = round(value)
    return values


class SsiVnstock:
    """Explicit adapter; never auto-discover a source/key or reuse Owner DNSE."""
    def __init__(self, seconds_per_request):
        if version("vnstock") != "6.0.4":
            raise SnapshotError("VNSTOCK_PIN_MISMATCH")
        from vnstock import Market, Reference
        self.market = Market("ssi")
        self.reference = Reference("ssi")
        self.pause = seconds_per_request
        self.last = None

    def call(self, func, **params):
        if self.last is not None:
            time.sleep(max(0, self.pause - (time.monotonic() - self.last)))
        self.last = time.monotonic()
        out = func(**params, compat="v6", floating=None)
        if str(out.attrs.get("source", "")).lower() != "ssi":
            raise SnapshotError("PROVENANCE_UNVERIFIED")
        return out

    def universe(self):
        return parse_universe(self.call(self.reference.equity.list, type="stock").to_dict("records"))

    def bars(self, ticker, venue, sector, start, end):
        asset = self.market.index(ticker) if ticker == "VNINDEX" else self.market.equity(ticker)
        out = self.call(asset.ohlcv, start=start, end=end, interval="1D")
        if ticker != "VNINDEX" and not out.empty:
            basis = out.attrs.get("column_basis", {})
            if any(basis.get(k) != "adjusted" for k in BAR_FIELDS if k != "volume"):
                raise SnapshotError("SSI_ADJUSTED_OHLC_BASIS_UNVERIFIED")
        return normalize_bars(out.to_dict("records"), ticker, venue, sector, start, end,
                              partial=bool(out.attrs.get("last_bar_partial")))

    def references(self, assets, end):
        out = self.call(self.reference.equity.price_limits, date=end)
        return normalize_reference(out.to_dict("records"), assets, end)


def validate_payload(payload, minimum=1000):
    if (payload.get("schema") != SCHEMA or payload.get("source") != SOURCE or payload.get("kind") != "EOD"
            or payload.get("adjustmentMode") != PRICE_BASIS or payload.get("priceUnit") != "VND"
            or payload.get("volumeUnit") != "shares"):
        raise SnapshotError("BASELINE_SCHEMA_OR_PROVENANCE")
    as_of = date.fromisoformat(payload["asOf"]).isoformat()
    rows = payload["rows"]
    if not isinstance(rows, list) or not rows or len(rows) > 750000:
        raise SnapshotError("BASELINE_ROW_BUDGET")
    seen = set()
    venue_counts = {v: 0 for v in VENUES}
    benchmark = []
    for r in rows:
        ticker, day, venue = r["ticker"], date.fromisoformat(r["date"]).isoformat(), r["exchange"]
        if (day > as_of or (ticker, day) in seen or
                (ticker != "VNINDEX" and (not re.fullmatch(r"[A-Z0-9]{3}", ticker) or venue not in VENUES))
                or (ticker == "VNINDEX" and venue != "INDEX")
                or not valid_bar({k: number(r[k]) for k in BAR_FIELDS})):
            raise SnapshotError("BASELINE_BAD_ROW")
        seen.add((ticker, day))
        if ticker == "VNINDEX":
            benchmark.append(day)
        elif day == as_of:
            venue_counts[venue] += 1
    coverage = payload.get("coverage") or {}
    expected = coverage.get("expected")
    if (len(benchmark) < 210 or max(benchmark) != as_of or not all(venue_counts.values())
            or type(expected) is not int or expected < minimum
            or sum(venue_counts.values()) < 0.95 * expected or sum(venue_counts.values()) > expected
            or coverage.get("complete") != sum(venue_counts.values())):
        raise SnapshotError("SNAPSHOT_COVERAGE")
    return rows


def build(source, plan, now, baseline=None, *, minimum=1000):
    end = plan["expected"]
    if baseline is not None:
        validate_payload(baseline, minimum)
        if baseline["asOf"] > end:
            raise SnapshotError("BASELINE_NEWER_THAN_TARGET")
        if baseline["asOf"] == end:
            return None  # no network for an already validated EOD session
    assets = source.universe()
    grouped = {}
    if baseline:
        for r in baseline["rows"]:
            grouped.setdefault(r["ticker"], {})[r["date"]] = r
    full_start = (date.fromisoformat(end) - timedelta(days=430)).isoformat()
    incremental_start = (date.fromisoformat(baseline["asOf"]) - timedelta(days=10)).isoformat() if baseline else None
    indexed = {}
    for ticker, (venue, sector) in assets.items():
        prior = grouped.get(ticker, {})
        start = incremental_start if prior else full_start
        fetched = source.bars(ticker, venue, sector, start, end)
        if any(day in fetched and any(abs(float(fetched[day][k])-float(r[k])) > 0.000001 for k in BAR_FIELDS)
               for day, r in prior.items() if day >= start):
            # Corporate-action recalculations can rewrite all adjusted history. Refresh only this symbol.
            fetched = source.bars(ticker, venue, sector, full_start, end)
            prior = {}
        if prior and fetched and max(prior) >= start and not set(fetched).intersection(prior):
            raise SnapshotError("INCREMENTAL_OVERLAP_MISSING")
        # Only preserve older bars not in the query window; do not reinsert removed bars.
        by_date = {d: r for d, r in prior.items() if d < start}
        by_date.update(fetched)
        ordered = [dict(by_date[d]) for d in sorted(by_date)[-KEEP:]]
        for current in ordered:
            current.pop("closeChangePct", None)
        if len(ordered) >= 2:
            prev, current = ordered[-2:]
            # Not changes vs reference. Do not name this 'changePct' or reuse it as exchange pct.
            current["closeChangePct"] = round((current["close"] / prev["close"] - 1) * 100, 4)
        indexed[ticker] = ordered

    references = source.references(assets, end)
    for ticker, reference in references.items():
        series = indexed[ticker]
        if series and series[-1]["date"] == end:
            latest = series[-1]
            # Catch obvious source-unit mismatches, not corporate actions or price-band violations.
            if not latest["close"] / 5 <= reference <= latest["close"] * 5:
                raise SnapshotError("SSI_REFERENCE_PRICE_SCALE_MISMATCH")
            latest["reference"] = reference

    uses_latest = lambda series: bool(series) and series[-1]["date"] == end
    expected = len(assets) - 1
    complete = sum(uses_latest(series) for ticker, series in indexed.items() if ticker != "VNINDEX")
    payload = {"schema": SCHEMA, "kind": "EOD", "asOf": end,
               "updatedAt": now.astimezone(timezone.utc).isoformat(),
               "source": SOURCE, "priceUnit": "VND", "indexPriceUnit": "points", "volumeUnit": "shares",
               "adjustmentMode": PRICE_BASIS, "volumeDefinitionVerified": False,
               "referenceBasis": "ssi-exchange-masterdata", "changeBasis": "adjusted-close-to-close",
               "calendarVersion": plan["calendarVersion"],
               "coverage": {"expected": expected, "complete": complete},
               "rows": [r for ticker in sorted(indexed) for r in indexed[ticker]]}
    validate_payload(payload, minimum)
    return payload


def ensure_private_path(path):
    work = (ROOT / "work/live-market").resolve()
    if work != ROOT / "work/live-market" or path.resolve() != work / "market_snapshot.json" or path.is_symlink():
        raise SnapshotError("OUTPUT_MUST_STAY_OUTSIDE_PUBLIC_TREE")


def read_baseline(path):
    ensure_private_path(path)
    if not path.exists():
        return None
    if path.stat().st_size > MAX_BYTES:
        raise SnapshotError("BASELINE_TOO_LARGE")
    return json.loads(path.read_bytes())


def atomic_write(path, payload):
    ensure_private_path(path)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(prefix=".market-snapshot-", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as sink:
            json.dump(payload, sink, allow_nan=False, ensure_ascii=False, separators=(",", ":"))
            sink.flush()
            os.fsync(sink.fileno())
        if Path(temp).stat().st_size > MAX_BYTES:
            raise SnapshotError("CANDIDATE_TOO_LARGE")
        os.replace(temp, path)
    finally:
        Path(temp).unlink(missing_ok=True)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", action="store_true", help="Collect a private candidate (requires authorization).")
    parser.add_argument("--manual", action="store_true", help="Allow an authorized manual collection outside the cron window.")
    parser.add_argument("--rebuild", action="store_true", help="Ignore but preserve the previous candidate until complete.")
    parser.add_argument("--seconds-per-request", type=float, default=3.6)
    opts = parser.parse_args(argv)
    now = datetime.now(timezone.utc)
    try:
        plan = market_plan(now)
        if not plan["verified"]:
            print("SKIPPED: TRACKER_CALENDAR_UNVERIFIED")
            return 0
        if not opts.manual and not plan["tradingDay"]:
            print("SKIPPED: NON_TRADING_DAY")
            return 0
        if not opts.manual and not plan["permittedFetchWindow"]:
            print("SKIPPED: OUTSIDE_COLLECTION_WINDOW")
            return 0
        if not opts.collect:
            print("CHECK_ONLY: NO_COLLECTION_OR_PUBLICATION", plan["expected"])
            return 0
        if os.environ.get("TRACKER_SSI_PRIVATE_COLLECTION_AUTHORIZED") != "true":
            raise SnapshotError("PRIVATE_COLLECTION_NOT_AUTHORIZED")
        if not all(os.environ.get(key) for key in ("SSI_API_KEY", "SSI_API_SECRET")):
            raise SnapshotError("SSI_MARKET_DATA_CREDENTIALS_REQUIRED")
        if not math.isfinite(opts.seconds_per_request) or opts.seconds_per_request < 3.6:
            raise SnapshotError("REQUEST_INTERVAL_BELOW_SAFETY_LIMIT")
        baseline = None if opts.rebuild else read_baseline(DEST)
        if baseline and baseline.get("asOf") == plan["expected"]:
            validate_payload(baseline)
            print("SKIPPED: TARGET_SESSION_ALREADY_VALIDATED")
            return 0
        logging.disable(logging.CRITICAL)
        with open(os.devnull, "w", encoding="utf-8") as sink, contextlib.redirect_stdout(sink), contextlib.redirect_stderr(sink):
            source = SsiVnstock(opts.seconds_per_request)
            payload = build(source, plan, now, baseline)
        if payload is None:
            print("SKIPPED: TARGET_SESSION_ALREADY_VALIDATED")
            return 0
        atomic_write(DEST, payload)
        print("CANDIDATE_VALIDATED_NOT_PUBLISHED", payload["asOf"], payload["coverage"])
        return 0
    except SnapshotError as error:
        print("FAILED:", error, file=sys.stderr)
    except Exception:
        # Third-party diagnostic messages may contain credentials, URLs and data.
        print("FAILED: SDK_NETWORK_DATA_OR_CALENDAR_ERROR", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
