from datetime import datetime, timezone

import pytest

from apps.trips.constants import METERS_PER_MILE
from apps.trips.constants import RiskLevel as R
from apps.trips.services.recommendation import explain, rank, summarize
from apps.trips.services.sampling import (
    cumulative_distances,
    place_checkpoints,
    segment_weights,
)

T0 = datetime(2026, 12, 14, 8, 0, tzinfo=timezone.utc)


def straight_route(miles: float, n: int = 200):
    """A straight east-west line along the equator, `miles` long, `n` vertices, 60 mph."""
    deg = miles * METERS_PER_MILE / 111_195.0  # ~metres per degree of longitude at the equator
    coords = [(deg * i / (n - 1), 0.0) for i in range(n)]
    cum = cumulative_distances(coords)
    secs = [m / METERS_PER_MILE * 60.0 for m in cum]  # 60 mph → 60 s per mile
    return coords, secs


def test_checkpoints_every_interval_plus_destination():
    coords, secs = straight_route(105)
    cps = place_checkpoints(coords, secs, T0, interval_miles=25)
    assert [round(c.mile) for c in cps] == [0, 25, 50, 75, 100, 105]


def test_eta_follows_the_engine_time_model():
    coords, secs = straight_route(100)
    cps = place_checkpoints(coords, secs, T0, interval_miles=50)
    assert abs((cps[1].eta - T0).total_seconds() - 50 * 60) < 5
    assert abs((cps[-1].eta - T0).total_seconds() - 100 * 60) < 5


def test_segment_weights_sum_to_route_length():
    w = segment_weights([0, 25, 50, 60])
    assert w == [12.5, 25.0, 17.5, 5.0]
    assert sum(w) == 60


def _summary(i, levels, duration):
    return summarize(i, 100, duration, [(25.0, lvl) for lvl in levels])


def test_ranking_follows_the_brief_order():
    fast_but_severe = _summary(0, [R.LOW, R.SEVERE, R.LOW, R.LOW], 3000)
    slow_and_safe = _summary(1, [R.LOW, R.HIGH, R.HIGH, R.LOW], 5000)
    middle = _summary(2, [R.LOW, R.HIGH, R.LOW, R.LOW], 6000)
    ranked = rank([fast_but_severe, slow_and_safe, middle])
    # No Severe beats Severe; then fewer High miles beats a faster route.
    assert [s.route_index for s in ranked] == [2, 1, 0]
    assert explain(ranked[0], ranked[1]) == (
        "Recommended for fewer High miles than the next best option."
    )


def test_ties_fall_through_to_travel_time():
    a = _summary(0, [R.LOW, R.MODERATE, R.LOW, R.LOW], 4000)
    b = _summary(1, [R.MODERATE, R.LOW, R.LOW, R.LOW], 3500)
    assert rank([a, b])[0].route_index == 1


def test_no_travel_miles_rank_last():
    no_travel = _summary(0, [R.NO_TRAVEL, R.LOW, R.LOW, R.LOW], 1000)
    severe = _summary(1, [R.SEVERE, R.SEVERE, R.LOW, R.LOW], 9000)
    assert rank([no_travel, severe])[0].route_index == 1


def test_unknown_forecast_is_reported_not_counted_as_low():
    s = summarize(0, 100, 1, [(50.0, R.HIGH), (50.0, None)])
    assert s.unknown_miles == 50
    assert s.average_risk == 2.0


def test_out_and_back_spur_is_removed_with_its_time():
    from apps.trips.services.routing import Route, remove_backtracks

    # A→B→C, spur C→D→C (10 s out, 10 s back), then C→E.
    coords = [(0, 0), (0, 1), (0, 2), (1, 2), (0, 2), (0, 3)]
    secs = [0, 10, 20, 30, 40, 50]
    r = remove_backtracks(Route(coords, secs, distance_m=0, duration_s=50))
    assert r.coords == [(0, 0), (0, 1), (0, 2), (0, 3)]
    assert r.vertex_seconds == [0, 10, 20, 30]
    assert r.duration_s == 30
