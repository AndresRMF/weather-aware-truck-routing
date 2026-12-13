"""Place checkpoints along a route and estimate when the truck reaches each one (pure, no I/O)."""

import math
from bisect import bisect_left
from dataclasses import dataclass
from datetime import datetime, timedelta

from apps.trips.constants import METERS_PER_MILE

EARTH_RADIUS_M = 6_371_008.8


@dataclass(frozen=True)
class Checkpoint:
    index: int
    lat: float
    lon: float
    mile: float  # distance from origin
    eta: datetime
    covers_miles: float  # route length this checkpoint stands for (see `segment_weights`)


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(a))


def cumulative_distances(coords: list[tuple[float, float]]) -> list[float]:
    """coords are (lon, lat), GeoJSON order. Returns metres from the first vertex."""
    out = [0.0]
    for (lon1, lat1), (lon2, lat2) in zip(coords, coords[1:]):
        out.append(out[-1] + haversine_m(lat1, lon1, lat2, lon2))
    return out


def _interp(xs: list[float], ys: list[float], x: float) -> float:
    i = bisect_left(xs, x)
    if i <= 0:
        return ys[0]
    if i >= len(xs):
        return ys[-1]
    x0, x1 = xs[i - 1], xs[i]
    t = 0.0 if x1 == x0 else (x - x0) / (x1 - x0)
    return ys[i - 1] + t * (ys[i] - ys[i - 1])


def segment_weights(miles: list[float]) -> list[float]:
    """Each checkpoint stands for the route between the midpoints to its neighbours.

    The weights sum to the route length, so "Severe miles" adds up to real road miles.
    """
    if len(miles) == 1:
        return [0.0]
    mids = [(a + b) / 2 for a, b in zip(miles, miles[1:])]
    bounds = [miles[0], *mids, miles[-1]]
    return [hi - lo for lo, hi in zip(bounds, bounds[1:])]


def place_checkpoints(
    coords: list[tuple[float, float]],
    vertex_seconds: list[float],
    departure: datetime,
    interval_miles: float,
) -> list[Checkpoint]:
    """Checkpoints at the origin, every `interval_miles`, and at the destination.

    `vertex_seconds[i]` is the routing engine's travel time from the origin to vertex i, so the
    ETA follows the engine's speed model (slow city streets, fast highway) instead of a flat speed.
    """
    if len(coords) < 2:
        raise ValueError("route geometry needs at least two points")
    if len(vertex_seconds) != len(coords):
        raise ValueError("vertex_seconds must match coords")

    cum_m = cumulative_distances(coords)
    total_m = cum_m[-1]
    step_m = interval_miles * METERS_PER_MILE
    targets = [k * step_m for k in range(int(total_m // step_m) + 1)]
    if total_m - targets[-1] > 1.0:
        targets.append(total_m)

    lons = [c[0] for c in coords]
    lats = [c[1] for c in coords]
    miles = [t / METERS_PER_MILE for t in targets]
    weights = segment_weights(miles)

    checkpoints = []
    for i, t in enumerate(targets):
        checkpoints.append(
            Checkpoint(
                index=i,
                lat=_interp(cum_m, lats, t),
                lon=_interp(cum_m, lons, t),
                mile=round(miles[i], 2),
                eta=departure + timedelta(seconds=_interp(cum_m, vertex_seconds, t)),
                covers_miles=weights[i],
            )
        )
    return checkpoints
