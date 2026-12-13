"""Weather risk classification for a single checkpoint (pure functions, no I/O)."""

from dataclasses import dataclass, field

from apps.trips.constants import (
    LOAD_RULE_NO_TRAVEL_MIN_LBS,
    LOAD_RULE_NO_TRAVEL_WIND_MPH,
    LOAD_RULE_SEVERE_MIN_LBS,
    LOAD_RULE_SEVERE_WIND_MPH,
    RAIN_IN_HR_BANDS,
    SNOW_IN_HR_BANDS,
    WIND_MPH_BANDS,
    RiskLevel,
)


@dataclass(frozen=True)
class Weather:
    wind_mph: float
    rain_in_hr: float
    snow_in_hr: float


@dataclass(frozen=True)
class RiskAssessment:
    level: RiskLevel
    # Which conditions produced the final level, e.g. ["wind", "load"]; empty when Low.
    drivers: list[str] = field(default_factory=list)


def classify_wind(mph: float) -> RiskLevel:
    for lower, level in WIND_MPH_BANDS:
        if mph >= lower:
            return level
    return RiskLevel.LOW


def _classify_precip(value: float, bands) -> RiskLevel:
    for lower, level, strict in bands:
        if (value > lower) if strict else (value >= lower):
            return level
    return RiskLevel.LOW


def classify_rain(in_hr: float) -> RiskLevel:
    return _classify_precip(in_hr, RAIN_IN_HR_BANDS)


def classify_snow(in_hr: float) -> RiskLevel:
    return _classify_precip(in_hr, SNOW_IN_HR_BANDS)


def wind_with_load(mph: float, load_lbs: float) -> RiskLevel:
    """Wind level after the load rules. Heavier trucks tolerate less crosswind."""
    level = classify_wind(mph)
    if level == RiskLevel.NO_TRAVEL:  # ≥55 mph: No Travel for any load
        return level
    if mph >= LOAD_RULE_NO_TRAVEL_WIND_MPH and load_lbs > LOAD_RULE_NO_TRAVEL_MIN_LBS:
        return RiskLevel.NO_TRAVEL
    if (
        LOAD_RULE_SEVERE_WIND_MPH <= mph < LOAD_RULE_NO_TRAVEL_WIND_MPH
        and load_lbs > LOAD_RULE_SEVERE_MIN_LBS
    ):
        return max(level, RiskLevel.SEVERE)
    return level


def assess(weather: Weather, load_lbs: float) -> RiskAssessment:
    """Checkpoint risk = the worst of wind (with load rules), rain and snow."""
    base_wind = classify_wind(weather.wind_mph)
    candidates = {
        "wind": wind_with_load(weather.wind_mph, load_lbs),
        "rain": classify_rain(weather.rain_in_hr),
        "snow": classify_snow(weather.snow_in_hr),
    }
    level = max(candidates.values())
    if level == RiskLevel.LOW:
        return RiskAssessment(RiskLevel.LOW, [])
    drivers = [name for name, lvl in candidates.items() if lvl == level]
    if "wind" in drivers and candidates["wind"] > base_wind:
        drivers.append("load")
    return RiskAssessment(level, drivers)
