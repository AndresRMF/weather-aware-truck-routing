"""End-to-end: POST /api/trips/ with both providers mocked at the HTTP layer."""

import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest
import respx
from django.core.cache import cache
from django.test import override_settings

from apps.trips.models import Trip

ORS = "https://ors.test"
METEO = "https://meteo.test/v1/forecast"

# Chicago → St. Louis-ish, ~260 mi: long enough that ORS native alternatives are skipped.
ORIGIN = {"label": "Chicago, IL", "lon": -87.63, "lat": 41.88}
DEST = {"label": "St. Louis, MO", "lon": -90.20, "lat": 38.63}


def feature(coords, duration_s, distance_m):
    n = len(coords)
    return {
        "type": "Feature",
        "geometry": {"type": "LineString", "coordinates": coords},
        "properties": {
            "summary": {"distance": distance_m, "duration": duration_s},
            "segments": [{"steps": [{"way_points": [0, n - 1], "duration": duration_s}]}],
        },
    }


def line(a, b, bend=0.0, n=60):
    """A gently bent polyline from a to b; `bend` pushes the middle sideways (degrees)."""
    pts = []
    for i in range(n):
        t = i / (n - 1)
        lon = a[0] + (b[0] - a[0]) * t + bend * 4 * t * (1 - t)
        lat = a[1] + (b[1] - a[1]) * t
        pts.append([lon, lat])
    return pts


def ors_handler(request):
    body = json.loads(request.content)
    coords = body["coordinates"]
    a, b = coords[0], coords[-1]
    if len(coords) == 2:  # main route: fast, straight
        geo = line(a, b)
        return httpx.Response(200, json={"features": [feature(geo, 4 * 3600, 420_000)]})
    via = coords[1]
    assert body["radiuses"] == [350, -1, 350]  # via points snap to the nearest road
    bend = via[0] - (a[0] + b[0]) / 2
    geo = line(a, b, bend=bend * 1.6)
    slower = 4 * 3600 + abs(bend) * 3600
    return httpx.Response(200, json={"features": [feature(geo, slower, 450_000)]})


def meteo_handler(request):
    """Calm everywhere except a windstorm east of lon -89.0 (where the straight route runs)."""
    lats = [float(x) for x in request.url.params["latitude"].split(",")]
    lons = [float(x) for x in request.url.params["longitude"].split(",")]
    start = int(datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
                .timestamp()) - 3600
    times = [start + 3600 * h for h in range(96)]
    out = []
    for lat, lon in zip(lats, lons):
        stormy = -89.2 < lon < -88.4 and 39.5 < lat < 41.0
        wind = 48.0 if stormy else 8.0
        out.append({"hourly": {
            "time": times,
            "wind_speed_10m": [wind] * 96,
            "wind_gusts_10m": [wind + 10] * 96,
            "rain": [0.0] * 96,
            "showers": [0.0] * 96,
            "snowfall": [0.0] * 96,
        }})
    return httpx.Response(200, json=out if len(out) > 1 else out[0])


@pytest.fixture
def providers():
    cache.clear()
    with override_settings(ORS_API_KEY="test", ORS_BASE_URL=ORS, OPEN_METEO_URL=METEO), \
            respx.mock(assert_all_called=False) as mock:
        mock.post(f"{ORS}/v2/directions/driving-hgv/geojson").mock(side_effect=ors_handler)
        mock.get(METEO).mock(side_effect=meteo_handler)
        yield mock


def payload(**kw):
    dep = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
    return {"origin": ORIGIN, "destination": DEST, "departure": dep, "load_lbs": 35_000,
            "interval_miles": 25, **kw}


@pytest.mark.django_db
def test_plan_returns_three_routes_and_avoids_the_storm(client, providers):
    resp = client.post("/api/trips/", payload(), content_type="application/json")
    assert resp.status_code == 201, resp.content
    plan = resp.json()["plan"]
    routes = plan["routes"]
    assert len(routes) == 3
    fastest = min(routes, key=lambda r: r["duration_s"])
    # 48 mph + 35,000 lb → No Travel on the fast straight route, so it must not be recommended.
    assert fastest["summary"]["miles_by_level"]["No Travel"] > 0
    assert plan["recommended_index"] != fastest["index"]
    rec = routes[plan["recommended_index"]]
    assert rec["rank"] == 1
    nt = lambda r: r["summary"]["miles_by_level"]["No Travel"]  # noqa: E731
    assert nt(rec) < nt(fastest)
    assert plan["recommendation_reason"].startswith("Recommended for")
    cp = rec["checkpoints"]
    assert cp[0]["mile"] == 0 and cp[1]["mile"] == pytest.approx(25, abs=0.1)
    assert "heatmap" not in plan and plan["forecast"]["hours"] == 48
    assert Trip.objects.count() == 1


@pytest.mark.django_db
def test_heatmap_is_computed_on_request_and_stored(client, providers):
    trip_id = client.post("/api/trips/", payload(), content_type="application/json").json()["id"]
    resp = client.get(f"/api/trips/{trip_id}/heatmap/")
    assert resp.status_code == 200
    heat = resp.json()
    assert heat["hours"] == 48 and heat["cells"]
    assert all(len(c["risk"]) == 49 for c in heat["cells"])
    # The stormy cells east of -89.0 show up as No Travel for this load.
    assert any(4 in c["risk"] for c in heat["cells"])
    saved = Trip.objects.get(pk=trip_id).plan
    assert saved["heatmap"] == heat and heat["base_time"] == saved["forecast"]["base_time"]


@pytest.mark.django_db
def test_light_load_turns_the_same_storm_into_severe(client, providers):
    resp = client.post("/api/trips/", payload(load_lbs=20_000), content_type="application/json")
    fastest = min(resp.json()["plan"]["routes"], key=lambda r: r["duration_s"])
    levels = fastest["summary"]["miles_by_level"]
    assert levels["No Travel"] == 0 and levels["Severe"] > 0


@pytest.mark.django_db
def test_saved_trip_can_be_fetched(client, providers):
    trip_id = client.post("/api/trips/", payload(), content_type="application/json").json()["id"]
    resp = client.get(f"/api/trips/{trip_id}/")
    assert resp.status_code == 200
    assert resp.json()["origin_label"] == "Chicago, IL"


@pytest.mark.django_db
@pytest.mark.parametrize(
    "override,field",
    [
        ({"interval_miles": 30}, "interval_miles"),
        ({"load_lbs": -1}, "load_lbs"),
        ({"departure": "2020-01-01T00:00:00Z"}, "departure"),
    ],
)
def test_invalid_requests_are_rejected(client, override, field):
    resp = client.post("/api/trips/", payload(**override), content_type="application/json")
    assert resp.status_code == 400
    assert field in resp.json()


@pytest.mark.django_db
def test_provider_failure_is_a_502_not_a_crash(client):
    cache.clear()
    with override_settings(ORS_API_KEY="test", ORS_BASE_URL=ORS), respx.mock as mock:
        mock.post(f"{ORS}/v2/directions/driving-hgv/geojson").mock(
            return_value=httpx.Response(500, text="boom"))
        resp = client.post("/api/trips/", payload(), content_type="application/json")
    assert resp.status_code == 502


def passing_storm_handler(request):
    """A windstorm over the whole corridor that blows out 12 hours from now."""
    lats = [float(x) for x in request.url.params["latitude"].split(",")]
    now_h = int(datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0).timestamp())
    times = [now_h - 3600 + 3600 * h for h in range(96)]
    wind = [48.0 if t < now_h + 12 * 3600 else 8.0 for t in times]
    out = [{"hourly": {"time": times, "wind_speed_10m": wind, "wind_gusts_10m": wind,
                       "rain": [0.0] * 96, "showers": [0.0] * 96, "snowfall": [0.0] * 96}}
           for _ in lats]
    return httpx.Response(200, json=out if len(out) > 1 else out[0])


@pytest.mark.django_db
def test_departure_scan_suggests_leaving_after_the_storm(client):
    cache.clear()
    with override_settings(ORS_API_KEY="test", ORS_BASE_URL=ORS, OPEN_METEO_URL=METEO), \
            respx.mock(assert_all_called=False) as mock:
        mock.post(f"{ORS}/v2/directions/driving-hgv/geojson").mock(side_effect=ors_handler)
        mock.get(METEO).mock(side_effect=passing_storm_handler)
        plan = client.post("/api/trips/", payload(), content_type="application/json").json()["plan"]
    scan = plan["departure_scan"]
    assert plan["no_travel_warning"] is True
    assert scan["options"][0]["offset_hours"] == 0
    assert scan["options"][0]["no_travel_miles"] > 0
    sug = scan["suggestion"]
    # Leaving 2 h from now, the storm (until +12 h) clears for the whole trip at +10 h.
    assert sug is not None and sug["offset_hours"] == 10
    assert sug["max_risk"] == "Low" and sug["no_travel_miles"] == 0


@pytest.mark.django_db
def test_no_suggestion_when_already_calm(client, providers):
    plan = client.post("/api/trips/", payload(), content_type="application/json").json()["plan"]
    # The recommended route already avoids the stationary storm; waiting can't improve it.
    assert plan["departure_scan"]["suggestion"] is None
    assert len(plan["departure_scan"]["options"]) >= 46


def test_points_in_one_grid_cell_share_one_forecast_call(settings):
    """Open-Meteo bills per location: nearby points must collapse into one requested cell."""
    from apps.trips.services import weather

    cache.clear()
    settings.OPEN_METEO_URL = METEO
    with respx.mock as mock:
        route = mock.get(METEO).mock(side_effect=meteo_handler)
        series = weather.fetch_hourly([(41.001, -88.001), (41.02, -88.03), (39.0, -90.0)])
    assert len(series) == 3 and series[0] is series[1]
    sent = route.calls[0].request.url.params["latitude"].split(",")
    assert len(sent) == 2


def test_rate_limit_is_retried(settings, monkeypatch):
    from apps.trips.services import weather

    cache.clear()
    settings.OPEN_METEO_URL = METEO
    monkeypatch.setattr(weather, "RETRY_WAITS_S", (0.0, 0.0))
    responses = iter([httpx.Response(429, json={"reason": "Minutely API request limit exceeded"})])

    def flaky(request):
        return next(responses, None) or meteo_handler(request)

    with respx.mock as mock:
        mock.get(METEO).mock(side_effect=flaky)
        assert len(weather.fetch_hourly([(41.0, -88.0)])) == 1



METNO = "https://api.met.no/weatherapi/locationforecast/2.0/compact"


def metno_doc(start_ts, temp_c=5.0, mm_1h=0.0, wind_ms=4.0):
    """60 hourly steps, then 6-hourly steps: the shape MET Norway returns."""
    def iso(t):
        return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    steps = []
    for h in range(60):
        steps.append({"time": iso(start_ts + h * 3600), "data": {
            "instant": {"details": {"wind_speed": wind_ms, "air_temperature": temp_c}},
            "next_1_hours": {"details": {"precipitation_amount": mm_1h}},
            "next_6_hours": {"details": {"precipitation_amount": mm_1h * 6}}}})
    for k in range(6):
        steps.append({"time": iso(start_ts + (60 + 6 * k) * 3600), "data": {
            "instant": {"details": {"wind_speed": wind_ms, "air_temperature": temp_c}},
            "next_6_hours": {"details": {"precipitation_amount": 12.0}}}})
    return {"properties": {"timeseries": steps}}


def test_metno_parse_units_snow_and_six_hour_blocks():
    from apps.trips.services import metno

    t0 = 1_800_000_000 - 1_800_000_000 % 3600
    cold = metno.parse(metno_doc(t0, temp_c=-3.0, mm_1h=2.54, wind_ms=10.0))
    assert cold.times[0] == t0 and cold.times[1] - cold.times[0] == 3600
    assert cold.wind_mph[0] == pytest.approx(22.37, abs=0.01)  # 10 m/s
    assert cold.rain_in[0] == 0 and cold.snow_in[0] == pytest.approx(0.7, abs=0.001)  # 2.54 mm water
    # A 6-hour block of 12 mm is spread as 2 mm/h over its six hours.
    i = cold.index_of(datetime.fromtimestamp(t0 + 62 * 3600, timezone.utc))
    assert cold.snow_in[i] == pytest.approx(2 * 0.7 / 2.54, abs=0.001)
    warm = metno.parse(metno_doc(t0, temp_c=4.0, mm_1h=2.54))
    assert warm.rain_in[0] == pytest.approx(0.1, abs=0.0001) and warm.snow_in[0] == 0


def test_rate_limit_falls_back_to_met_norway(settings, monkeypatch):
    from apps.trips.services import weather

    cache.clear()
    settings.OPEN_METEO_URL = METEO
    monkeypatch.setattr(weather, "RETRY_WAITS_S", (0.0, 0.0))
    now_h = int(datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0).timestamp())
    with respx.mock as mock:
        om = mock.get(METEO).mock(
            return_value=httpx.Response(429, json={"reason": "Daily API request limit exceeded"}))
        mn = mock.get(METNO).mock(return_value=httpx.Response(200, json=metno_doc(now_h, wind_ms=22.0)))
        first = weather.fetch_hourly([(41.0, -88.0), (39.0, -90.0)])
        second = weather.fetch_hourly([(40.0, -89.0)])
    assert len(first) == 2 and first[0].wind_mph[0] == pytest.approx(49.21, abs=0.01)
    assert mn.call_count == 3
    assert om.call_count == 1  # a daily limit is not retried, then Open-Meteo is skipped for a while
    assert len(second) == 1


def test_both_providers_down_is_a_clear_error(settings, monkeypatch):
    from apps.trips.services import weather

    cache.clear()
    settings.OPEN_METEO_URL = METEO
    monkeypatch.setattr(weather, "RETRY_WAITS_S", (0.0,))
    with respx.mock as mock:
        mock.get(METEO).mock(return_value=httpx.Response(429, json={"reason": "Daily API request limit exceeded"}))
        mock.get(METNO).mock(return_value=httpx.Response(503))
        with pytest.raises(weather.WeatherError, match="both weather providers failed"):
            weather.fetch_hourly([(41.0, -88.0)])
