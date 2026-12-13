"""Fallback forecasts from MET Norway's Locationforecast 2.0 (free, global, no key).

Used when Open-Meteo refuses with a rate limit. Open-Meteo counts its free quota per IP address,
and a shared cloud IP can exhaust it before this app makes a single call; MET Norway has no daily
quota, only "identify yourself, cache, and stay under 20 requests/second".

Conversions to the brief's units:
- wind: m/s → mph (sustained 10 m wind, same as the Open-Meteo path)
- precipitation: mm of water per hour → in/h. Hourly steps cover the first ~60 h; after that the
  feed has 6-hour totals, spread evenly over their hours.
- rain vs snow: the feed has no snowfall field, so precipitation at or below 0 °C counts as snow,
  converted with Open-Meteo's own ratio (1 mm water ≈ 0.7 cm of snow), else as rain.
"""

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import httpx
from django.conf import settings
from django.core.cache import cache

URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact"
PARALLEL_REQUESTS = 12
MAX_REQUESTS_PER_S = 18  # MET Norway's limit is 20/s per client
GRID_DEG = 0.2  # ~22 km cells: one request per location, so the fallback groups points more
MS_TO_MPH = 2.236936
MM_TO_IN = 1 / 25.4
SNOW_CM_PER_MM_WATER = 0.7
SNOW_MAX_TEMP_C = 0.0
HOUR = 3600


class MetNoError(Exception):
    pass


# One pooled client for all requests: keep-alive skips a TLS handshake per location, which is
# most of the cost on a small (0.1 CPU) host. httpx.Client is safe to share across threads.
_client: httpx.Client | None = None
_client_lock = threading.Lock()


def _http() -> httpx.Client:
    global _client
    with _client_lock:
        if _client is None:
            _client = httpx.Client(
                headers={"User-Agent": settings.METNO_USER_AGENT, "Accept-Encoding": "gzip"},
                timeout=settings.PROVIDER_TIMEOUT_S,
                limits=httpx.Limits(max_connections=PARALLEL_REQUESTS, max_keepalive_connections=PARALLEL_REQUESTS),
            )
        return _client


class _Pacer:
    """Spaces request starts so the whole pool stays under MAX_REQUESTS_PER_S."""

    def __init__(self, per_s: float):
        self.gap = 1.0 / per_s
        self.next = 0.0
        self.lock = threading.Lock()

    def wait(self):
        with self.lock:
            now = time.monotonic()
            start = max(now, self.next)
            self.next = start + self.gap
        if start > now:
            time.sleep(start - now)


def _ts(iso: str) -> int:
    return int(datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp())


def _precip_split(mm_per_h: float, temp_c: float | None) -> tuple[float, float]:
    """(rain in/h, snow in/h) from liquid-water mm/h and the air temperature."""
    if mm_per_h <= 0:
        return 0.0, 0.0
    if temp_c is not None and temp_c <= SNOW_MAX_TEMP_C:
        return 0.0, mm_per_h * SNOW_CM_PER_MM_WATER / 2.54
    return mm_per_h * MM_TO_IN, 0.0


def parse(doc: dict):
    """Locationforecast JSON → the same HourlySeries the Open-Meteo path builds."""
    from apps.trips.services.weather import HourlySeries  # avoid an import cycle

    steps = doc["properties"]["timeseries"]
    hours: dict[int, tuple[float, float, float]] = {}  # ts → (wind mph, rain in/h, snow in/h)
    for i, step in enumerate(steps):
        t = _ts(step["time"])
        data = step["data"]
        inst = data["instant"]["details"]
        wind = (inst.get("wind_speed") or 0.0) * MS_TO_MPH
        temp = inst.get("air_temperature")
        if "next_1_hours" in data:
            span, total = 1, data["next_1_hours"]["details"].get("precipitation_amount", 0.0)
        elif "next_6_hours" in data:
            span, total = 6, data["next_6_hours"]["details"].get("precipitation_amount", 0.0)
        else:
            continue
        # Don't spread a 6-hour block past the next step (steps can be closer than 6 h).
        if i + 1 < len(steps):
            span = max(1, min(span, (_ts(steps[i + 1]["time"]) - t) // HOUR))
        rain, snow = _precip_split((total or 0.0) / (6 if "next_1_hours" not in data else 1), temp)
        for h in range(span):
            hours.setdefault(t + h * HOUR, (wind, rain, snow))
    if not hours:
        raise MetNoError("empty forecast")
    times = list(range(min(hours), max(hours) + HOUR, HOUR))
    filled = [hours.get(ts) for ts in times]
    last = filled[0]
    for k, v in enumerate(filled):  # forward-fill any gap
        last = v if v is not None else last
        filled[k] = last
    return HourlySeries(
        times=times,
        wind_mph=[round(w, 2) for w, _, _ in filled],
        gust_mph=[round(w, 2) for w, _, _ in filled],  # compact feed has no gusts
        rain_in=[round(r, 4) for _, r, _ in filled],
        snow_in=[round(s, 4) for _, _, s in filled],
    )


def _fetch_one(cell: tuple[float, float], pacer: _Pacer):
    lat, lon = cell
    key = f"metno:{lat:.2f},{lon:.2f}"
    doc = cache.get(key)
    if doc is None:
        pacer.wait()
        try:
            resp = _http().get(URL, params={"lat": f"{lat:.2f}", "lon": f"{lon:.2f}"})
        except httpx.HTTPError as exc:
            raise MetNoError(f"MET Norway unreachable: {exc}") from exc
        if resp.status_code != 200:
            raise MetNoError(f"MET Norway returned {resp.status_code}")
        doc = resp.json()
        cache.set(key, doc, timeout=30 * 60)
    return parse(doc)


def snap(lat: float, lon: float) -> tuple[float, float]:
    return (round(round(lat / GRID_DEG) * GRID_DEG, 2), round(round(lon / GRID_DEG) * GRID_DEG, 2))


def fetch_cells(cells: list[tuple[float, float]]):
    """One series per (lat, lon) point, same order; nearby points share one request."""
    snapped = [snap(lat, lon) for lat, lon in cells]
    unique = list(dict.fromkeys(snapped))
    pacer = _Pacer(MAX_REQUESTS_PER_S)
    with ThreadPoolExecutor(max_workers=min(PARALLEL_REQUESTS, max(1, len(unique)))) as pool:
        series = dict(zip(unique, pool.map(lambda c: _fetch_one(c, pacer), unique)))
    return [series[c] for c in snapped]
