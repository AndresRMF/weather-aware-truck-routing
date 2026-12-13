"""Hourly forecasts from Open-Meteo (free, no key), batched by location, with MET Norway as fallback.

Units are requested in mph and inches, so values compare directly with the brief's thresholds.
Hourly precipitation is the total for that hour, i.e. already in/hr.
Rain = `rain` + `showers` (Open-Meteo splits large-scale rain from convective showers).
"""

import hashlib
import logging
import time
import json
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timezone

import httpx
from django.conf import settings
from django.core.cache import cache

from apps.trips.services import metno
from apps.trips.services.risk import Weather

log = logging.getLogger(__name__)

BATCH = 50
PARALLEL_REQUESTS = 3
GRID_DEG = 0.1  # ~11 km; Open-Meteo's models are ~3-11 km, so finer adds calls, not detail
RETRY_WAITS_S = (1.5, 4.0)
FORECAST_DAYS = 4  # 48 h slider + trips that run past it
HOURLY = "wind_speed_10m,wind_gusts_10m,rain,showers,snowfall"


class WeatherError(Exception):
    pass


@dataclass
class HourlySeries:
    """Forecast for one location: parallel arrays indexed by hour."""

    times: list[int]  # unix seconds, UTC, on the hour
    wind_mph: list[float]
    gust_mph: list[float]
    rain_in: list[float]
    snow_in: list[float]

    def at(self, when: datetime) -> Weather | None:
        """Forecast for the hour that contains `when`; None if outside the forecast window."""
        i = self.index_of(when)
        return None if i is None else self.weather(i)

    def weather(self, i: int) -> Weather:
        return Weather(
            wind_mph=self.wind_mph[i] or 0.0,
            rain_in_hr=self.rain_in[i] or 0.0,
            snow_in_hr=self.snow_in[i] or 0.0,
        )

    def index_of(self, when: datetime) -> int | None:
        ts = int(when.timestamp())
        if not self.times or ts < self.times[0] or ts >= self.times[-1] + 3600:
            return None
        return (ts - self.times[0]) // 3600


def _parse(item) -> HourlySeries:
    h = item["hourly"]
    rain = [(r or 0.0) + (s or 0.0) for r, s in zip(h["rain"], h["showers"])]
    return HourlySeries(
        times=h["time"],
        wind_mph=h["wind_speed_10m"],
        gust_mph=h["wind_gusts_10m"],
        rain_in=rain,
        snow_in=h["snowfall"],
    )


def _get_with_retry(params) -> httpx.Response:
    """GET the forecast; on 429 (rate limit) wait and retry a couple of times."""
    for attempt, wait in enumerate((*RETRY_WAITS_S, None)):
        try:
            resp = httpx.get(settings.OPEN_METEO_URL, params=params, timeout=settings.PROVIDER_TIMEOUT_S)
        except httpx.HTTPError as exc:
            raise WeatherError(f"weather provider unreachable: {exc}") from exc
        if resp.status_code != 429 or wait is None or "daily" in resp.text.lower():
            return resp  # a daily limit won't clear in seconds: don't wait for it
        log.warning("Open-Meteo rate limit (attempt %d), retrying in %.1f s", attempt + 1, wait)
        time.sleep(wait)
    return resp  # pragma: no cover


def _fetch_chunk(chunk: list[tuple[float, float]]) -> list:
    key = "wx:" + hashlib.sha1(json.dumps(chunk).encode()).hexdigest()
    data = cache.get(key)
    if data is not None:
        return data
    params = {
        "latitude": ",".join(str(p[0]) for p in chunk),
        "longitude": ",".join(str(p[1]) for p in chunk),
        "hourly": HOURLY,
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "timezone": "UTC",
        "timeformat": "unixtime",
        "forecast_days": FORECAST_DAYS,
    }
    resp = _get_with_retry(params)
    if resp.status_code != 200:
        try:
            reason = resp.json().get("reason", "")
        except ValueError:
            reason = ""
        msg = f"weather provider returned {resp.status_code}" + (f": {reason}" if reason else "")
        raise (RateLimited if resp.status_code == 429 else WeatherError)(msg)
    data = resp.json()
    if isinstance(data, dict):  # a single location comes back as an object
        data = [data]
    cache.set(key, data, timeout=30 * 60)
    return data


def _cell(lat: float, lon: float) -> tuple[float, float]:
    """Snap to the forecast grid we query: points in one ~11 km cell share one forecast."""
    return (round(round(lat / GRID_DEG) * GRID_DEG, 3), round(round(lon / GRID_DEG) * GRID_DEG, 3))


class RateLimited(WeatherError):
    pass


FALLBACK_FLAG = "wx:open-meteo-rate-limited"
FALLBACK_FOR_S = 30 * 60


def fetch_hourly(points: list[tuple[float, float]]) -> list[HourlySeries]:
    """points are (lat, lon). Returns one series per point, same order.

    Open-Meteo counts every location as a call, so points are first snapped to a GRID_DEG grid
    (about the resolution of the weather models behind it) and each cell is fetched once.
    Unique cells go out in batches of BATCH, a few batches at a time; results keep input order.

    If Open-Meteo answers with a rate limit (its free quota is per IP, and cloud IPs are shared),
    the same cells come from MET Norway instead, and Open-Meteo is skipped for FALLBACK_FOR_S.
    """
    cells = [_cell(lat, lon) for lat, lon in points]
    unique = list(dict.fromkeys(cells))
    if not unique:
        return []
    series = None
    if not cache.get(FALLBACK_FLAG):
        try:
            series = _from_open_meteo(unique)
        except RateLimited as exc:
            log.warning("Open-Meteo rate-limited (%s); using MET Norway for %d min", exc, FALLBACK_FOR_S // 60)
            cache.set(FALLBACK_FLAG, True, timeout=FALLBACK_FOR_S)
    if series is None:
        try:
            series = metno.fetch_cells(unique)
        except metno.MetNoError as exc:
            raise WeatherError(f"both weather providers failed; fallback said: {exc}") from exc
    by_cell = dict(zip(unique, series))
    return [by_cell[c] for c in cells]


def _from_open_meteo(unique: list[tuple[float, float]]) -> list[HourlySeries]:
    chunks = [unique[i : i + BATCH] for i in range(0, len(unique), BATCH)]
    with ThreadPoolExecutor(max_workers=min(PARALLEL_REQUESTS, len(chunks))) as pool:
        results = list(pool.map(_fetch_chunk, chunks))
    return [_parse(item) for data in results for item in data]


def utc_hour(dt: datetime) -> datetime:
    return dt.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
