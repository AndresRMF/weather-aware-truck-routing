"""Ties routing, sampling, weather and risk together into one trip plan."""

import math
from bisect import bisect_left
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from apps.trips.constants import FORECAST_HORIZON_HOURS, METERS_PER_MILE, RiskLevel
from apps.trips.services import recommendation, risk, routing, sampling, weather

CORRIDOR_OFFSET_MILES = 20  # heatmap width on each side of a route
CORRIDOR_MAX_POINTS = 400
CORRIDOR_SNAP_DEG = 0.15  # ~10 mi; dedupes points shared by overlapping routes


@dataclass
class TripRequest:
    origin: tuple[float, float]  # (lon, lat)
    destination: tuple[float, float]
    departure: datetime
    load_lbs: float
    interval_miles: int


def _route_payload(idx, route, checkpoints, assessed, summary):
    cps = []
    for cp, (wx, a) in zip(checkpoints, assessed):
        cps.append(
            {
                "index": cp.index,
                "lat": round(cp.lat, 5),
                "lon": round(cp.lon, 5),
                "mile": cp.mile,
                "eta": cp.eta.isoformat(),
                "covers_miles": round(cp.covers_miles, 2),
                "weather": None
                if wx is None
                else {
                    "wind_mph": round(wx.wind_mph, 1),
                    "rain_in_hr": round(wx.rain_in_hr, 3),
                    "snow_in_hr": round(wx.snow_in_hr, 3),
                },
                "risk": None if a is None else a.level.label,
                "risk_level": None if a is None else int(a.level),
                "drivers": [] if a is None else a.drivers,
            }
        )
    return {
        "index": idx,
        "geometry": [[round(lon, 5), round(lat, 5)] for lon, lat in route.coords],
        "distance_miles": round(route.distance_miles, 1),
        "duration_s": round(route.duration_s),
        "arrival": checkpoints[-1].eta.isoformat(),
        "summary": {
            "miles_by_level": {
                lvl.label: round(m, 1) for lvl, m in summary.miles_by_level.items()
            },
            "average_risk": round(summary.average_risk, 2),
            "max_risk": summary.max_level.label,
            "unknown_miles": round(summary.unknown_miles, 1),
        },
        "checkpoints": cps,
    }


def _corridor_points(routes) -> list[tuple[float, float]]:
    """(lat, lon) points along and beside every route, snapped and deduped."""
    longest = max(r.distance_miles for r in routes)
    # Keep the grid under the cap: ~3 points per station (centre + both sides) per route.
    stations_budget = CORRIDOR_MAX_POINTS / (3 * len(routes))
    spacing_mi = max(10.0, longest / stations_budget)
    seen, pts = set(), []
    for r in routes:
        cum = sampling.cumulative_distances(r.coords)
        step = spacing_mi * METERS_PER_MILE
        d = 0.0
        while d <= cum[-1]:
            i = min(bisect_left(cum, d), len(cum) - 1)  # first vertex at or past distance d
            j = min(i + 1, len(r.coords) - 1)
            i0 = max(j - 1, 0)
            (lon0, lat0), (lon1, lat1) = r.coords[i0], r.coords[j]
            kx = math.cos(math.radians(lat0))
            dx, dy = (lon1 - lon0) * kx, lat1 - lat0
            n = math.hypot(dx, dy) or 1e-9
            nx, ny = -dy / n, dx / n
            off_deg = CORRIDOR_OFFSET_MILES * METERS_PER_MILE / 111_195.0
            lon, lat = r.coords[i]
            for side in (0, 1, -1):
                p_lat = lat + side * ny * off_deg
                p_lon = lon + side * nx * off_deg / kx
                key = (round(p_lat / CORRIDOR_SNAP_DEG), round(p_lon / CORRIDOR_SNAP_DEG))
                if key not in seen:
                    seen.add(key)
                    pts.append((p_lat, p_lon))
            d += step
    return pts[:CORRIDOR_MAX_POINTS]


def _corridor_heatmap(routes, load_lbs, now):
    pts = _corridor_points(routes)
    series = weather.fetch_hourly(pts)
    base = weather.utc_hour(now)
    cells = []
    for (lat, lon), s in zip(pts, series):
        levels = []
        for h in range(FORECAST_HORIZON_HOURS + 1):
            i = s.index_of(base + timedelta(hours=h))
            levels.append(None if i is None else int(risk.assess(s.weather(i), load_lbs).level))
        cells.append({"lat": round(lat, 4), "lon": round(lon, 4), "risk": levels})
    return {"base_time": base.isoformat(), "hours": FORECAST_HORIZON_HOURS, "cells": cells}


def plan(req: TripRequest, client: routing.OrsClient | None = None, now=None) -> dict:
    now = now or datetime.now(timezone.utc)
    client = client or routing.OrsClient()
    routes = client.routes(req.origin, req.destination, req.load_lbs)

    per_route_cps = [
        sampling.place_checkpoints(r.coords, r.vertex_seconds, req.departure, req.interval_miles)
        for r in routes
    ]
    # One weather batch for every checkpoint of every route.
    flat = [cp for cps in per_route_cps for cp in cps]
    series = weather.fetch_hourly([(cp.lat, cp.lon) for cp in flat])
    by_cp = iter(series)

    payloads, summaries = [], []
    for idx, (route, cps) in enumerate(zip(routes, per_route_cps)):
        assessed = []
        for cp in cps:
            wx = next(by_cp).at(cp.eta)
            assessed.append((wx, None if wx is None else risk.assess(wx, req.load_lbs)))
        summary = recommendation.summarize(
            idx,
            route.distance_miles,
            route.duration_s,
            [(cp.covers_miles, None if a is None else a.level) for cp, (_, a) in zip(cps, assessed)],
        )
        summaries.append(summary)
        payloads.append(_route_payload(idx, route, cps, assessed, summary))

    ranked = recommendation.rank(summaries)
    best = ranked[0]
    for p in payloads:
        p["rank"] = next(i for i, s in enumerate(ranked) if s.route_index == p["index"]) + 1

    return {
        "request": {
            "origin": list(req.origin),
            "destination": list(req.destination),
            "departure": req.departure.isoformat(),
            "load_lbs": req.load_lbs,
            "interval_miles": req.interval_miles,
        },
        "recommended_index": best.route_index,
        "recommendation_reason": recommendation.explain(
            best, ranked[1] if len(ranked) > 1 else None
        ),
        "no_travel_warning": best.miles_by_level[RiskLevel.NO_TRAVEL] > 0,
        "routes": payloads,
        "heatmap": _corridor_heatmap(routes, req.load_lbs, now),
        "generated_at": now.isoformat(),
    }
