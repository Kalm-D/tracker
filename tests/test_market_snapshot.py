import copy
from datetime import date, datetime, timedelta, timezone
import importlib.util
from pathlib import Path
import unittest

path = Path(__file__).resolve().parents[1] / "tracker-tools/build_market_snapshot.py"
spec = importlib.util.spec_from_file_location("market_snapshot", path)
snapshot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(snapshot)

ASSETS = {"FPT": ("HOSE", "tech"), "PVS": ("HNX", "energy"),
          "MSR": ("UPCOM", "materials"), "VNINDEX": ("INDEX", "")}


def at(iso):
    return datetime.fromisoformat(iso + "+07:00")


class FakeSource:
    def __init__(self, *, missing=None, adjusted=False):
        self.calls = []
        self.missing = missing
        self.adjusted = adjusted

    def universe(self):
        return ASSETS

    def references(self, assets, end):
        return {ticker: 10000 for ticker in assets if ticker not in {"VNINDEX", "MSR"}}

    def bars(self, ticker, venue, sector, start, end):
        self.calls.append((ticker, start, end))
        lo, hi = date.fromisoformat(start), date.fromisoformat(end)
        count = (hi - lo).days + 1
        days = [lo + timedelta(days=i) for i in range(count)]
        scale = 0.90 if self.adjusted and ticker == "FPT" else 1
        bars = [{"time": t.isoformat(), "open": 10 * scale, "high": 12 * scale,
                 "low": 9 * scale, "close": (11 if t.day % 2 else 10) * scale, "volume": 50000}
                for t in days if t.weekday() < 5 and not (ticker == self.missing and t == hi)]
        return snapshot.normalize_bars(bars, ticker, venue, sector, start, end)


class SnapshotTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.now = at("2026-12-10T15:44:00")
        cls.plan = snapshot.market_plan(cls.now)
        cls.baseline = snapshot.build(FakeSource(), cls.plan, cls.now, minimum=3)

    def test_calendar_and_cutoff(self):
        at_mid = snapshot.market_plan(at("2026-12-10T15:15:00"))
        self.assertTrue(at_mid["sessionWindow"])
        self.assertEqual(at_mid["expected"], "2026-12-09")
        self.assertEqual(self.plan["expected"], "2026-12-10")
        self.assertTrue(self.plan["permittedFetchWindow"])
        self.assertFalse(snapshot.market_plan(at("2026-11-24T11:00:00"))["tradingDay"])
        self.assertFalse(snapshot.market_plan(at("2026-12-12T11:00:00"))["tradingDay"])
        self.assertFalse(snapshot.market_plan(at("2027-01-04T09:30:00"))["verified"])

    def test_built_contract_source_and_scope(self):
        p = self.baseline
        self.assertEqual(p["schema"], "tracker-market-snapshot/1")
        self.assertEqual(p["kind"], "EOD")
        self.assertEqual(p["source"], "vnstock:ssi")
        self.assertEqual(p["coverage"], {"expected": 3, "complete": 3})
        self.assertEqual(p["adjustmentMode"], "provider-adjusted")
        self.assertFalse(p["volumeDefinitionVerified"])
        groups = {t: [r for r in p["rows"] if r["ticker"] == t] for t in ASSETS}
        for t, rows in groups.items():
            self.assertEqual(len(rows), 252)
            self.assertEqual(rows[-1]["date"], self.plan["expected"])
            self.assertEqual(rows[-1]["exchange"], ASSETS[t][0])
            self.assertEqual(rows[-1]["close"], 10 if t == "VNINDEX" else 10000)
            self.assertIn("closeChangePct", rows[-1])
            if t in {"VNINDEX", "MSR"}:
                self.assertNotIn("reference", rows[-1])
            else:
                self.assertEqual(rows[-1]["reference"], 10000)
            self.assertNotIn("changePct", rows[-1])
            self.assertNotIn("valueMatchedVnd", rows[-1])

    def test_initial_directory_validation(self):
        records = [{"type": "stock", "symbol": t, "exchange": v}
                   for t,(v, _) in ASSETS.items() if t != "VNINDEX"]
        self.assertEqual(set(snapshot.parse_universe(records, minimum=3)), set(ASSETS))
        self.assertRaises(snapshot.SnapshotError, snapshot.parse_universe, records[:-1], 3)
        self.assertRaises(snapshot.SnapshotError, snapshot.parse_universe, records + records[:1], 3)

    def test_reference_rejects_wrong_board_session_exchange_and_duplicates(self):
        day = "2026-12-10"
        row = dict(symbol="FPT", trading_date=day, exchange="HOSE", board="G1", reference_price=10.5)
        self.assertEqual(snapshot.normalize_reference([row], ASSETS, day), {"FPT": 10500})
        row.pop("board")
        self.assertEqual(snapshot.normalize_reference([row], ASSETS, day), {"FPT": 10500})
        for rows in [[dict(row, board="G2")], [dict(row, exchange="HNX")],
                     [dict(row, trading_date="2026-12-09")], [row, row]]:
            with self.assertRaises(snapshot.SnapshotError):
                snapshot.normalize_reference(rows, ASSETS, day)

    def test_intraday_candle_and_invalid_are_never_certified(self):
        start, end = "2026-12-09", "2026-12-10"
        def r(d, **kw):
            return dict({"time": d, "open": 10, "high": 12, "low": 9, "close": 11, "volume": 100}, **kw)
        norm = lambda rows, partial=False: snapshot.normalize_bars(rows, "FPT", "HOSE", "", start, end, partial)
        self.assertEqual(set(norm([r(start), r(end)], partial=True)), {start})
        for rows in [[r(start, high=8)], [r(start, volume=1.5)], [r(start), r(start)],
                     [r("2026-12-11")], [r(start, close=float("nan"))]]:
            with self.assertRaises(snapshot.SnapshotError):
                norm(rows)

    def test_preserve_old_candidate_and_incremental_fetch(self):
        baseline = copy.deepcopy(self.baseline)
        current = at("2026-12-11T15:44:00")
        plan = snapshot.market_plan(current)
        same = FakeSource()
        self.assertIsNone(snapshot.build(same, self.plan, self.now, baseline, minimum=3))
        self.assertFalse(same.calls)
        incr = FakeSource()
        p = snapshot.build(incr, plan, current, baseline, minimum=3)
        self.assertEqual(p["asOf"], "2026-12-11")
        self.assertTrue(all(start == "2026-11-30" for _, start, _ in incr.calls))
        self.assertEqual(baseline, self.baseline)

    def test_adjustment_refreshes_whole_series_for_affected_symbol(self):
        current = at("2026-12-11T15:44:00")
        src = FakeSource(adjusted=True)
        p = snapshot.build(src, snapshot.market_plan(current), current, copy.deepcopy(self.baseline), minimum=3)
        self.assertEqual(len(src.calls), 5)
        self.assertLess([start for symbol,start,_ in src.calls if symbol == "FPT"][1], "2026-11-30")
        self.assertTrue(all(r["open"] == 9000 for r in p["rows"] if r["ticker"] == "FPT"))

    def test_coverage_fails_closed_for_missing_symbol_or_benchmark(self):
        for ticker in ["FPT", "VNINDEX"]:
            with self.subTest(ticker=ticker):
                with self.assertRaises(snapshot.SnapshotError):
                    snapshot.build(FakeSource(missing=ticker), self.plan, self.now, minimum=3)

    def test_no_output_inside_the_public_tree(self):
        with self.assertRaises(snapshot.SnapshotError):
            snapshot.ensure_private_path(snapshot.ROOT / "public/data/market_snapshot.json")

if __name__ == "__main__":
    unittest.main()
