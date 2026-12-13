"""Ties routing, sampling, weather and risk together into one trip plan."""

import math
from bisect import bisect_left
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from apps.trips.constants import FORECAST_HORIZON_HOURS, METERS_PER_MILE, RiskLevel
from apps.trips.services import recommendation, risk, routing, sampling, weather

CORRIDOR_OFFSET_MILES = 20  # heatmap width on each side of a route
CORRIDOR_MAX_POINTS = 220
CORRIDOR_SNAP_DEG = 0.15  # ~10 mi; dedupes points shared by overlapping routes
DEPARTURE_STEP_HOURS = 1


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


def _corridor_heatmap(pts, series, load_lbs, base):
    cells = []
    for (lat, lon), s in zip(pts, series):
        levels = []
        for h in range(FORECAST_HORIZON_HOURS + 1):
            i = s.index_of(base + timedelta(hours=h))
            levels.append(None if i is None else int(risk.assess(s.weather(i), load_lbs).level))
        cells.append({"lat": round(lat, 4), "lon": round(lon, 4), "risk": levels})
    return {"base_time": base.isoformat(), "hours": FORECAST_HORIZON_HOURS, "cells": cells}


def _assess_routes(routes, per_route_cps, per_route_series, load_lbs, shift=timedelta(0)):
    """Assess every checkpoint as if the truck left `shift` later. Returns (assessed, summaries)."""
    all_assessed, summaries = [], []
    for idx, (route, cps, series) in enumerate(zip(routes, per_route_cps, per_route_series)):
        assessed = []
        for cp, s in zip(cps, series):
            wx = s.at(cp.eta + shift)
            assessed.append((wx, None if wx is None else risk.assess(wx, load_lbs)))
        summaries.append(
            recommendation.summarize(
                idx,
                route.distance_miles,
                route.duration_s,
                [(cp.covers_miles, None if a is None else a.level) for cp, (_, a) in zip(cps, assessed)],
            )
        )
        all_assessed.append(assessed)
    return all_assessed, summaries


def _safety_key(s: recommendation.RouteSummary):
    """The brief's risk criteria without travel time: what a later departure could improve."""
    return s.sort_key()[:3]


def departure_scan(routes, per_route_cps, per_route_series, req, now, baseline):
    """Re-score every route for each later departure hour inside the forecast window.

    No extra API calls: the checkpoints' hourly forecasts are already fetched, so leaving h hours
    later just means reading each checkpoint's forecast h hours later. ETAs shift with the
    departure (same route, same driving time).
    """
    latest = now + timedelta(hours=FORECAST_HORIZON_HOURS)
    options = []
    h = 0
    while req.departure + timedelta(hours=h) <= latest:
        _, summaries = _assess_routes(
            routes, per_route_cps, per_route_series, req.load_lbs, timedelta(hours=h)
        )
        best = recommendation.rank(summaries)[0]
        m = best.miles_by_level
        options.append(
            {
                "offset_hours": h,
                "departure": (req.departure + timedelta(hours=h)).isoformat(),
                "route_index": best.route_index,
                "max_risk": best.max_level.label,
                "max_risk_level": int(best.max_level),
                "no_travel_miles": round(m[RiskLevel.NO_TRAVEL], 1),
                "severe_miles": round(m[RiskLevel.SEVERE], 1),
                "high_miles": round(m[RiskLevel.HIGH], 1),
                "average_risk": round(best.average_risk, 2),
                "unknown_miles": round(best.unknown_miles, 1),
                "_key": _safety_key(best),
                "_unknown": best.unknown_miles,
            }
        )
        h += DEPARTURE_STEP_HOURS

    # Suggest the earliest departure that reaches the SAFEST outcome available in the window,
    # if that beats leaving as planned. Options that look safer only because part of the trip
    # fell outside the forecast are not eligible.
    suggestion = None
    eligible = [o for o in options[1:] if o["_unknown"] <= baseline.unknown_miles + 0.1]
    if eligible:
        safest = min(o["_key"] for o in eligible)
        if safest < _safety_key(baseline):
            best_opt = next(o for o in eligible if o["_key"] == safest)
            suggestion = {k: v for k, v in best_opt.items() if not k.startswith("_")}
    for opt in options:
        del opt["_key"], opt["_unknown"]
    return {"step_hours": DEPARTURE_STEP_HOURS, "options": options, "suggestion": suggestion}


def plan(req: TripRequest, client: routing.OrsClient | None = None, now=None) -> dict:
    now = now or datetime.now(timezone.utc)
    client = client or routing.OrsClient()
    routes = client.routes(req.origin, req.destination, req.load_lbs)

    per_route_cps = [
        sampling.place_checkpoints(r.coords, r.vertex_seconds, req.departure, req.interval_miles)
        for r in routes
    ]
    # One weather fetch (batched, concurrent) for every checkpoint of every route. The heatmap
    # corridor is fetched separately (heatmap_for), so the routes come back sooner.
    flat = [cp for cps in per_route_cps for cp in cps]
    cp_series = weather.fetch_hourly([(cp.lat, cp.lon) for cp in flat])
    per_route_series, k = [], 0
    for cps in per_route_cps:
        per_route_series.append(cp_series[k : k + len(cps)])
        k += len(cps)

    all_assessed, summaries = _assess_routes(routes, per_route_cps, per_route_series, req.load_lbs)
    payloads = [
        _route_payload(idx, route, cps, assessed, summary)
        for idx, (route, cps, assessed, summary) in enumerate(
            zip(routes, per_route_cps, all_assessed, summaries)
        )
    ]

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
        "departure_scan": departure_scan(
            routes, per_route_cps, per_route_series, req, now, best
        ),
        # The slider's hour 0. The heatmap (heatmap_for) is computed against this same hour.
        "forecast": {"base_time": weather.utc_hour(now).isoformat(), "hours": FORECAST_HORIZON_HOURS},
        "generated_at": now.isoformat(),
    }


@dataclass
class _StoredRoute:
    coords: list[tuple[float, float]]
    distance_miles: float


def heatmap_for(plan_payload: dict, load_lbs: float) -> dict:
    """The corridor heatmap for a stored plan, rebuilt from its saved route geometry.

    Kept out of plan() on purpose: it is the bulk of the forecast points, and the routes and the
    recommendation don't need it. The frontend asks for it right after the plan arrives.
    """
    routes = [
        _StoredRoute([tuple(c) for c in r["geometry"]], r["distance_miles"])
        for r in plan_payload["routes"]
    ]
    pts = _corridor_points(routes)
    series = weather.fetch_hourly(pts)
    base = datetime.fromisoformat(plan_payload["forecast"]["base_time"])
    return _corridor_heatmap(pts, series, load_lbs, base)
