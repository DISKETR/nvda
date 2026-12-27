#!/usr/bin/env python3
"""Refresh only the public, synchronized closing series. Python 3.9+ with tzdata."""
import argparse
import csv
import datetime as dt
import http.client
import json
import math
import os
from pathlib import Path
import sys
import tempfile
import time
from urllib.parse import quote
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


NY = ZoneInfo("America/New_York")
DAY = dt.timedelta(days=1)
SYMBOLS = ("NVDA", "^SOX", "^IXIC")
HEADER = "date,open,high,low,close,volume,sox,ixic,event,source"
MAX_RESPONSE = 1_000_000

# Same exchange exceptions as tidal-macro/ui/stockResearch/usTradingDates.js.
# Review before extending the calendar: https://www.nyse.com/trade/hours-calendars
CLOSED = set("""
2021-01-01 2021-01-18 2021-02-15 2021-04-02 2021-05-31 2021-07-05 2021-09-06 2021-11-25 2021-12-24
2022-01-17 2022-02-21 2022-04-15 2022-05-30 2022-06-20 2022-07-04 2022-09-05 2022-11-24 2022-12-26
2023-01-02 2023-01-16 2023-02-20 2023-04-07 2023-05-29 2023-06-19 2023-07-04 2023-09-04 2023-11-23 2023-12-25
2024-01-01 2024-01-15 2024-02-19 2024-03-29 2024-05-27 2024-06-19 2024-07-04 2024-09-02 2024-11-28 2024-12-25
2025-01-01 2025-01-09 2025-01-20 2025-02-17 2025-04-18 2025-05-26 2025-06-19 2025-07-04 2025-09-01 2025-11-27 2025-12-25
2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25
2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24
2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19 2028-07-04 2028-09-04 2028-11-23 2028-12-25
""".split())
SHORT = set("""
2021-11-26 2022-11-25 2023-07-03 2023-11-24 2024-07-03 2024-11-29 2024-12-24
2025-07-03 2025-11-28 2025-12-24 2026-11-27 2026-12-24 2027-11-26 2028-07-03 2028-11-24
""".split())


class CheckError(ValueError):
    """Only print messages composed locally. Source payloads are never logged."""


def check(valid, message):
    if not valid:
        raise CheckError(message)


def is_session(day):
    check(2021 <= day.year <= 2028, "exchange calendar needs updating")
    return day.weekday() < 5 and day.isoformat() not in CLOSED


def close_time(day):
    hour = 13 if day.isoformat() in SHORT else 16
    return dt.datetime.combine(day, dt.time(hour), NY)


def latest_close(now):
    day = now.astimezone(NY).date()
    while not is_session(day) or now < close_time(day):
        day -= DAY
    return day


def next_session(day):
    day += DAY
    while not is_session(day):
        day += DAY
    return day


def clock(stamp):
    check(type(stamp) is int and 0 < stamp < 2**32, "invalid source timestamp")
    return dt.datetime.fromtimestamp(stamp, NY)


def price(value):
    check(type(value) in (float, int) and math.isfinite(value) and 0.01 <= value <= 1e9,
          "invalid quote")
    return f"{value:.2f}"


def parse(symbol, payload, now, end):
    chart = payload["chart"]
    check(chart.get("error") is None and len(chart["result"]) == 1, "Yahoo chart unavailable")
    record = chart["result"][0]
    meta = record["meta"]
    kind = "EQUITY" if symbol == "NVDA" else "INDEX"
    check((meta["symbol"], meta["instrumentType"], meta["exchangeTimezoneName"],
           meta["dataGranularity"], meta["currency"]) ==
          (symbol, kind, "America/New_York", "1d", "USD"), "unexpected instrument or units")
    observed = clock(meta["regularMarketTime"])
    times = record["timestamp"]
    check(type(times) is list and 200 <= len(times) <= 261, "unexpected history length")
    check(close_time(end) <= observed <= now, "latest market close not yet confirmed")
    check(observed.date() == clock(times[-1]).date(), "last bar and market clock disagree")
    fields = ("open", "high", "low", "close", "volume") if symbol == "NVDA" else ("close",)
    q = record["indicators"]["quote"][0]
    check(all(type(q[k]) is list and len(q[k]) == len(times) for k in fields), "column mismatch")
    rows = {}
    previous = None
    for i, stamp in enumerate(times):
        at = clock(stamp)
        day = at.date()
        check(at <= now and is_session(day), "unscheduled or future observation")
        if previous is not None:
            check(next_session(previous) == day, "duplicate, missing or unordered session")
        previous = day
        if day > end:
            continue  # Today's still-open bar is excluded, even when quotes are available.
        if symbol == "NVDA":
            o, h, low, c, volume = (q[k][i] for k in fields)
            values = [price(v) for v in (o, h, low, c)]
            check(low <= min(o, c) <= max(o, c) <= h, "invalid NVDA price range")
            check(type(volume) is int and 0 < volume < 2**53, "invalid NVDA volume")
            rows[day] = values + [str(volume)]
        else:
            rows[day] = [price(q["close"][i])]
    check(200 <= len(rows) <= 260 and end in rows, "latest complete daily series missing")
    return rows


def build(payloads, now):
    end = latest_close(now)
    frames = [parse(key, payloads[key], now, end) for key in SYMBOLS]
    check(all(f.keys() == frames[0].keys() for f in frames[1:]), "inconsistent trading dates")
    return [[d.isoformat(), *frames[0][d], *frames[1][d], *frames[2][d], "", ""]
            for d in frames[0]]


def fetch(symbol):
    # Same source as tidal-macro/feeds/market.py. Retain the quote series,
    # not dividend-adjusted closes. Only OHLCV and two index closes leave memory.
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/" +
           quote(symbol, safe="") + "?interval=1d&range=1y")
    request = Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=10) as response:
                check(response.geturl() == url, "unexpected redirect")
                raw = response.read(MAX_RESPONSE + 1)
                check(len(raw) <= MAX_RESPONSE, "response too large")
                return json.loads(raw)
        except (OSError, http.client.HTTPException, UnicodeError, json.JSONDecodeError):
            if attempt == 2:
                raise CheckError(f"{symbol} unavailable after three attempts") from None
            time.sleep(1 + attempt)


def publish(path, rows):
    if path.exists():
        with path.open(encoding="utf-8-sig", newline="") as stream:
            reader = csv.reader(stream)
            check(next(reader, []) == HEADER.split(","), "unexpected existing CSV")
            previous = list(reader)
        check(previous and len(previous[-1]) == 10, "invalid existing CSV")
        prior = dt.date.fromisoformat(previous[-1][0])
        check(dt.date.fromisoformat(rows[-1][0]) >= prior, "refusing a date regression")
        if rows == previous:
            return False
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="",
                                         dir=path.parent, delete=False) as f:
            tmp = Path(f.name)
            writer = csv.writer(f, lineterminator="\n")
            writer.writerow(HEADER.split(","))
            writer.writerows(rows)
        tmp.chmod(0o644)
        os.replace(tmp, path)
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("data/daily.csv"))
    args = parser.parse_args()
    try:
        payloads = {key: fetch(key) for key in SYMBOLS}
        rows = build(payloads, dt.datetime.now(NY))
        action = "Updated" if publish(args.output, rows) else "Unchanged"
    except Exception as exc:
        message = str(exc) if isinstance(exc, CheckError) else type(exc).__name__
        print(f"Refresh failed ({message}). Existing CSV retained.", file=sys.stderr)
        return 1
    print(f"{action}: {len(rows)} complete sessions, {rows[0][0]} to {rows[-1][0]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
