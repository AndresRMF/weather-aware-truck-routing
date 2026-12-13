import pytest

from apps.trips.constants import RiskLevel as R
from apps.trips.services.risk import (
    Weather,
    assess,
    classify_rain,
    classify_snow,
    classify_wind,
    wind_with_load,
)


@pytest.mark.parametrize(
    "mph,level",
    [(0, R.LOW), (24.9, R.LOW), (25, R.MODERATE), (34.9, R.MODERATE), (35, R.HIGH),
     (44.9, R.HIGH), (45, R.SEVERE), (54.9, R.SEVERE), (55, R.NO_TRAVEL), (80, R.NO_TRAVEL)],
)
def test_wind_bands(mph, level):
    assert classify_wind(mph) == level


@pytest.mark.parametrize(
    "inches,level",
    [(0, R.LOW), (0.099, R.LOW), (0.10, R.MODERATE), (0.24, R.MODERATE), (0.25, R.HIGH),
     (0.49, R.HIGH), (0.50, R.SEVERE), (1.00, R.SEVERE), (1.01, R.NO_TRAVEL)],
)
def test_rain_bands(inches, level):
    assert classify_rain(inches) == level


@pytest.mark.parametrize(
    "inches,level",
    [(0, R.LOW), (0.49, R.LOW), (0.5, R.MODERATE), (1.0, R.HIGH), (2.0, R.SEVERE),
     (3.0, R.SEVERE), (3.01, R.NO_TRAVEL)],
)
def test_snow_bands(inches, level):
    assert classify_snow(inches) == level


@pytest.mark.parametrize(
    "mph,lbs,level",
    [
        (55, 0, R.NO_TRAVEL),  # ≥55 mph: No Travel for any load
        (50, 30_000, R.SEVERE),  # 45–54 needs MORE than 30,000 lb
        (50, 30_001, R.NO_TRAVEL),
        (40, 40_000, R.HIGH),  # 35–44 needs MORE than 40,000 lb
        (40, 40_001, R.SEVERE),
        (34, 80_000, R.MODERATE),  # below 35 mph load does not matter
        (50, 45_000, R.NO_TRAVEL),  # heavier load still No Travel, never downgraded
    ],
)
def test_load_rules(mph, lbs, level):
    assert wind_with_load(mph, lbs) == level


def test_worst_condition_wins_and_names_drivers():
    a = assess(Weather(wind_mph=10, rain_in_hr=0.3, snow_in_hr=1.2), load_lbs=10_000)
    assert a.level == R.HIGH
    assert a.drivers == ["rain", "snow"]


def test_load_is_named_when_it_escalates_wind():
    a = assess(Weather(wind_mph=40, rain_in_hr=0, snow_in_hr=0), load_lbs=42_000)
    assert a.level == R.SEVERE
    assert a.drivers == ["wind", "load"]


def test_calm_weather_is_low_without_drivers():
    a = assess(Weather(0, 0, 0), load_lbs=80_000)
    assert a.level == R.LOW and a.drivers == []
