"""Truck routes from openrouteservice (driving-hgv profile).

Why via-point alternatives: the public ORS API only returns alternative routes for trips under
~100 km, and long-haul trucking is mostly longer. So we ask for the best truck route, then force
two detours through via points placed perpendicular to the trip's midpoint, and drop any candidate
that mostly overlaps a route we already have. Under 100 km we use ORS's own alternatives first.
"""

import logging
import math
from dataclasses import dataclass

from concurrent.futures import ThreadPoolExecutor

import httpx
from django.conf import settings

from apps.trips.constants import LBS_PER_TONNE, METERS_PER_MILE, ROUTE_OPTIONS

log = logging.getLogger(__name__)

NATIVE_ALTERNATIVES_MAX_M = 95_000
# Detour offsets as a fraction of the straight-line trip length, tried in order.
VIA_OFFSETS = (0.12, -0.12, 0.22, -0.22, 0.35, -0.35)
MAX_OVERLAP = 0.8


class RoutingError(Exception):
    pass


@dataclass
class Route:
    coords: list[tuple[float, float]]  # (lon, lat)
    vertex_seconds: list[float]  # engine travel time from origin to each vertex
    distance_m: float
    duration_s: float

    @property
    def distance_miles(self) -> float:
        return self.distance_m / METERS_PER_MILE


def _vertex_seconds(coords, segments) -> list[float]:
    """Spread each ORS step's duration over its vertices, proportional to distance."""
    from apps.trips.services.sampling import cumulative_distances

    cum = cumulative_distances(coords)
    secs = [0.0] * len(coords)
    for seg in segments:
        for step in seg.get("steps", []):
            a, b = step["way_points"]
            if b <= a:
                continue
            span = cum[b] - cum[a]
            start = secs[a]
            for i in range(a + 1, b + 1):
                frac = (cum[i] - cum[a]) / span if span else 1.0
                secs[i] = start + frac * step["duration"]
    return secs


def _parse(feature) -> Route:
    coords = [tuple(c[:2]) for c in feature["geometry"]["coordinates"]]
    props = feature["properties"]
    summary = props.get("summary", {})
    return Route(
        coords=coords,
        vertex_seconds=_vertex_seconds(coords, props.get("segments", [])),
        distance_m=float(summary.get("distance", 0.0)),
        duration_s=float(summary.get("duration", 0.0)),
    )


def remove_backtracks(route: Route) -> Route:
    """Cut out-and-back spurs: a via point that sits on a side road makes the engine drive to it
    and return the same way. When the path comes back to a vertex it already visited, the loop in
    between is dropped and its time and distance are taken off the totals."""
    from apps.trips.services.sampling import cumulative_distances

    key = lambda c: (round(c[0], 5), round(c[1], 5))  # noqa: E731  (~1 m)
    coords, secs = [], []
    seen: dict = {}
    removed_s = 0.0
    for c, s in zip(route.coords, route.vertex_seconds):
        k = key(c)
        if k in seen:  # back where we were: drop the loop
            j = seen[k]
            removed_s += (s - removed_s) - secs[j]
            for dropped in coords[j + 1 :]:
                seen.pop(key(dropped), None)
            del coords[j + 1 :], secs[j + 1 :]
            continue
        seen[k] = len(coords)
        coords.append(c)
        secs.append(s - removed_s)
    if len(coords) == len(route.coords):
        return route
    return Route(
        coords=coords,
        vertex_seconds=secs,
        distance_m=cumulative_distances(coords)[-1],
        duration_s=secs[-1],
    )


def _overlap(a: Route, b: Route, grid: float = 0.01) -> float:
    """Share of route a's ~1 km cells that route b also passes through."""

    def cells(r):
        return {(round(lon / grid), round(lat / grid)) for lon, lat in r.coords}

    ca = cells(a)
    return len(ca & cells(b)) / len(ca) if ca else 1.0


def _via_point(origin, destination, offset_frac):
    """A point perpendicular to the origin→destination line at its midpoint."""
    (lon1, lat1), (lon2, lat2) = origin, destination
    mid_lon, mid_lat = (lon1 + lon2) / 2, (lat1 + lat2) / 2
    kx = math.cos(math.radians(mid_lat))  # degrees of lon are shorter away from the equator
    dx, dy = (lon2 - lon1) * kx, lat2 - lat1
    length = math.hypot(dx, dy) or 1e-9
    px, py = -dy / length, dx / length  # unit normal
    off = offset_frac * length
    return (mid_lon + px * off / kx, mid_lat + py * off)


class OrsClient:
    def __init__(self, api_key: str | None = None, base_url: str | None = None, timeout=None):
        self.api_key = api_key if api_key is not None else settings.ORS_API_KEY
        self.base_url = base_url or settings.ORS_BASE_URL
        self.timeout = timeout or settings.PROVIDER_TIMEOUT_S

    def _post(self, coordinates, load_lbs, alternatives: bool):
        if not self.api_key:
            raise RoutingError("ORS_API_KEY is not configured")
        body = {
            "coordinates": [list(c) for c in coordinates],
            # Ends snap within the default 350 m; a via point is just a nudge, so let it snap to
            # the nearest road however far (otherwise most land in a field and get rejected).
            "radiuses": [350] + [-1] * (len(coordinates) - 2) + [350],
            "instructions": True,
            "preference": "recommended",
            "options": {
                "vehicle_type": "hgv",
                "profile_params": {
                    "restrictions": {"weight": round(load_lbs / LBS_PER_TONNE, 2)}
                },
            },
        }
        if alternatives:
            body["alternative_routes"] = {
                "target_count": ROUTE_OPTIONS,
                "weight_factor": 1.6,
                "share_factor": 0.6,
            }
        resp = httpx.post(
            f"{self.base_url}/v2/directions/driving-hgv/geojson",
            json=body,
            headers={"Authorization": self.api_key},
            timeout=self.timeout,
        )
        if resp.status_code != 200:
            detail = resp.text[:300]
            raise RoutingError(f"routing provider returned {resp.status_code}: {detail}")
        return [_parse(f) for f in resp.json().get("features", [])]

    def routes(self, origin, destination, load_lbs: float) -> list[Route]:
        """Up to ROUTE_OPTIONS distinct truck routes, fastest first.

        The direct request and every via-point request go out at the same time (they don't
        depend on each other), so the wait is one round trip instead of four.
        """
        straight_m = math.dist(origin, destination) * 111_000
        native = straight_m < NATIVE_ALTERNATIVES_MAX_M
        vias = [_via_point(origin, destination, frac) for frac in VIA_OFFSETS]

        def via_routes(via):
            try:
                return self._post([origin, via, destination], load_lbs, alternatives=False)
            except RoutingError as exc:  # via point off-road, in the sea, etc.
                log.info("via %s rejected: %s", via, exc)
                return []

        with ThreadPoolExecutor(max_workers=1 + len(vias)) as pool:
            direct = pool.submit(self._post, [origin, destination], load_lbs, native)
            via_futures = [pool.submit(via_routes, v) for v in vias]
            found = direct.result()  # a failure here is a real error: let it raise
            if not found and native:
                found = self._post([origin, destination], load_lbs, alternatives=False)
            if not found:
                raise RoutingError("no route found between these points")
            # Via results are taken in offset order, closest first, so the choice is deterministic.
            for fut in via_futures:
                if len(found) >= ROUTE_OPTIONS:
                    break
                for cand in map(remove_backtracks, fut.result()):
                    if all(_overlap(cand, r) < MAX_OVERLAP for r in found):
                        found.append(cand)
        return sorted(found, key=lambda r: r.duration_s)[:ROUTE_OPTIONS]


def geocode(text: str, size: int = 5, api_key: str | None = None) -> list[dict]:
    """ORS/Pelias autocomplete, limited to the US and Canada (the brief speaks miles and lb)."""
    key = api_key if api_key is not None else settings.ORS_API_KEY
    if not key:
        raise RoutingError("ORS_API_KEY is not configured")
    resp = httpx.get(
        settings.GEOCODE_URL,
        params={"text": text, "size": size, "boundary.country": "US,CA"},
        headers={"Authorization": key},
        timeout=settings.PROVIDER_TIMEOUT_S,
    )
    if resp.status_code != 200:
        raise RoutingError(f"geocoder returned {resp.status_code}")
    out = []
    for f in resp.json().get("features", []):
        lon, lat = f["geometry"]["coordinates"]
        out.append({"label": f["properties"].get("label", ""), "lon": lon, "lat": lat})
    return out
