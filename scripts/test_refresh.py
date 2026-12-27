"""Offline checks. Run python3 -m unittest discover -s scripts -p 'test_refresh.py'."""
import contextlib
import datetime as dt
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import refresh as r


def ny(s):
    return dt.datetime.fromisoformat(s).replace(tzinfo=r.NY)


def make_feed(when):
    """Generate synthetic observations; prices never touch the production CSV."""
    d = when.date()
    days = []
    while len(days) < 251:
        if r.is_session(d):
            days.append(d)
        d -= r.DAY
    days.reverse()
    stamps = [int(dt.datetime.combine(d, dt.time(9, 30), r.NY).timestamp()) for d in days]
    data = {}
    for i, symbol in enumerate(r.SYMBOLS):
        quote = {field: [v] * len(stamps) for field, v in
                 dict(open=20.5, high=23, low=20, close=21.2+i, volume=10 if not i else 0).items()}
        record = {
            "meta": {"symbol": symbol, "currency": "USD", "exchangeTimezoneName": "America/New_York",
                     "dataGranularity": "1d", "instrumentType": "INDEX" if i else "EQUITY",
                     "regularMarketTime": int(min(when, r.close_time(days[-1])).timestamp())},
            "timestamp": stamps.copy(), "indicators": {"quote": [quote]},
        }
        data[symbol] = {"chart": {"result": [record], "error": None}}
    return data


class TestDaily(unittest.TestCase):
    def setUp(self):
        self.now = ny("2026-12-24T13:40")
        self.feeds = make_feed(self.now)
        self.nvda = self.feeds["NVDA"]["chart"]["result"][0]

    def test_exact_csv_contract_and_noop(self):
        rows = r.build(self.feeds, self.now)
        self.assertEqual(len(rows), 251)
        self.assertEqual(rows[-1], ["2026-12-24", "20.50", "23.00", "20.00", "21.20",
                                    "10", "22.20", "23.20", "", ""])
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "nested" / "daily.csv"
            self.assertTrue(r.publish(target, rows))
            self.assertFalse(r.publish(target, rows))
            lines = target.read_text().splitlines()
            self.assertEqual(lines[0], "date,open,high,low,close,volume,sox,ixic,event,source")
            self.assertTrue(all(len(s.split(",")) == 10 and s.endswith(",,") for s in lines[1:]))

    def test_session_boundaries(self):
        cases = [
            ("2026-12-24T12:59:59", "2026-12-23"),
            ("2026-12-24T13:00", "2026-12-24"),
            ("2026-12-27T18:00", "2026-12-24"),
            ("2026-12-28T15:59:59", "2026-12-24"),
            ("2026-12-28T16:00", "2026-12-28"),
            ("2026-07-03T18:00", "2026-07-02"),
        ]
        for stamp, expected in cases:
            with self.subTest(stamp=stamp):
                now = ny(stamp)
                self.assertEqual(r.build(make_feed(now), now)[-1][0], expected)
        for stamp, expected in [("2026-07-06T20:00:00+00:00", "2026-07-06"),
                                ("2026-12-28T20:00:00+00:00", "2026-12-24")]:
            self.assertEqual(r.latest_close(dt.datetime.fromisoformat(stamp)).isoformat(), expected)
        with self.assertRaises(r.CheckError):
            r.latest_close(ny("2029-01-02T17:00"))

    def test_stale_intraday_and_mislabeled_feeds_rejected(self):
        for field, value in (("regularMarketTime", int(ny("2026-12-24T12:59").timestamp())),
                             ("regularMarketTime", int(ny("2026-12-24T13:41").timestamp())),
                             ("symbol", "SOXX"), ("currency", "EUR"), ("dataGranularity", "1wk"),
                             ("instrumentType", "ETF"), ("exchangeTimezoneName", "UTC")):
            with self.subTest(key=field), patch.dict(self.nvda["meta"], {field: value}):
                with self.assertRaises(r.CheckError):
                    r.build(self.feeds, self.now)
        with self.assertRaises(r.CheckError):
            r.build(self.feeds, ny("2026-12-28T16:10"))

    def test_invalid_ohlcv(self):
        quote = self.nvda["indicators"]["quote"][0]
        for field, value in [("volume", True), ("volume", 0), ("volume", 0.5), ("low", 22),
                             ("high", 20), ("close", None), ("open", float("nan"))]:
            with self.subTest(field=field, value=value), patch.dict(quote, {field: [value]*251}):
                with self.assertRaises(r.CheckError):
                    r.build(self.feeds, self.now)

    def test_duplicate_and_missing_sessions(self):
        times = self.nvda["timestamp"]
        with patch.dict(self.nvda, {"timestamp": times[:5]+[times[4]]+times[6:]}):
            with self.assertRaises(r.CheckError):
                r.build(self.feeds, self.now)
        for s in r.SYMBOLS:
            rec = self.feeds[s]["chart"]["result"][0]
            rec["timestamp"].pop(5)
            for seq in rec["indicators"]["quote"][0].values():
                seq.pop(5)
        with self.assertRaises(r.CheckError):
            r.build(self.feeds, self.now)

    def test_different_start_dates_rejected(self):
        rec = self.feeds["^SOX"]["chart"]["result"][0]
        rec["timestamp"].pop(0)
        rec["indicators"]["quote"][0]["close"].pop(0)
        with self.assertRaises(r.CheckError):
            r.build(self.feeds, self.now)

    def test_atomic_rollback_and_failed_network(self):
        rows = r.build(self.feeds, self.now)
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "daily.csv"
            r.publish(target, rows)
            saved = target.read_bytes()
            with self.assertRaises(r.CheckError):
                r.publish(target, rows[:-1])
            with patch.object(r.os, "replace", side_effect=OSError()), self.assertRaises(OSError):
                r.publish(target, rows[1:])
            self.assertEqual(list(target.parent.iterdir()), [target])
            with patch.object(r, "urlopen", side_effect=OSError("upstream detail")) as req, \
                    patch.object(r.time, "sleep"), patch("sys.argv", ["refresh", "--output", str(target)]), \
                    contextlib.redirect_stderr(io.StringIO()) as out:
                self.assertEqual(r.main(), 1)
                self.assertEqual(req.call_count, 3)
                self.assertNotIn("upstream detail", out.getvalue())
            self.assertEqual(target.read_bytes(), saved)


if __name__ == "__main__":
    unittest.main()
