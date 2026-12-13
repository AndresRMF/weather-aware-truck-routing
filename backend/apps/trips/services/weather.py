"""Hourly forecasts from Open-Meteo (free, no key), batched by location.

Units are requested in mph and inches, so values compare directly with the brief's thresholds.
Hourly precipitation is the total for that hour, i.e. already in/hr.
Rain = `rain` + `showers` (Open-Meteo splits large-scale rain from convective showers).
"""

import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timezone

import httpx
from django.conf import settings
from django.core.cache import cache

from apps.trips.services.risk import Weather

BATCH = 50
PARALLEL_REQUESTS = 4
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
    try:
        resp = httpx.get(settings.OPEN_METEO_URL, params=params, timeout=settings.PROVIDER_TIMEOUT_S)
    except httpx.HTTPError as exc:
        raise WeatherError(f"weather provider unreachable: {exc}") from exc
    if resp.status_code != 200:
        raise WeatherError(f"weather provider returned {resp.status_code}")
    data = resp.json()
    if isinstance(data, dict):  # a single location comes back as an object
        data = [data]
    cache.set(key, data, timeout=30 * 60)
    return data


def fetch_hourly(points: list[tuple[float, float]]) -> list[HourlySeries]:
    """points are (lat, lon). Returns one series per point, same order.

    Batches of BATCH locations are fetched concurrently (a few at a time, to stay polite to the
    free API); results keep the input order.
    """
    chunks = [
        [(round(lat, 3), round(lon, 3)) for lat, lon in points[start : start + BATCH]]
        for start in range(0, len(points), BATCH)
    ]
    if not chunks:
        return []
    with ThreadPoolExecutor(max_workers=min(PARALLEL_REQUESTS, len(chunks))) as pool:
        results = list(pool.map(_fetch_chunk, chunks))
    return [_parse(item) for data in results for item in data]


def utc_hour(dt: datetime) -> datetime:
    return dt.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
