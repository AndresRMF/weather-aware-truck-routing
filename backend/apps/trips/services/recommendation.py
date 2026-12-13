"""Route summaries and the recommendation order from the brief (pure, no I/O).

Order: fewest Severe miles → fewest High miles → lowest average risk → shortest travel time.
The brief has no rule for No Travel miles; we rank them first (a route you must not drive can't
beat one you can), so the full key is (no_travel, severe, high, avg_risk, duration).
"""

from dataclasses import dataclass

from apps.trips.constants import MILES_PRECISION, RiskLevel


@dataclass(frozen=True)
class RouteSummary:
    route_index: int
    distance_miles: float
    duration_s: float
    miles_by_level: dict[RiskLevel, float]
    average_risk: float  # mile-weighted mean of RiskLevel values, 0 (Low) … 4 (No Travel)
    max_level: RiskLevel
    unknown_miles: float  # checkpoints past the forecast horizon or missing data

    def sort_key(self):
        m = self.miles_by_level
        return (
            round(m[RiskLevel.NO_TRAVEL], MILES_PRECISION),
            round(m[RiskLevel.SEVERE], MILES_PRECISION),
            round(m[RiskLevel.HIGH], MILES_PRECISION),
            round(self.average_risk, 3),
            self.duration_s,
        )


def summarize(route_index, distance_miles, duration_s, assessed) -> RouteSummary:
    """`assessed` is a list of (covers_miles, RiskLevel | None); None = no forecast."""
    miles = {level: 0.0 for level in RiskLevel}
    known = weighted = unknown = 0.0
    worst = RiskLevel.LOW
    for covers, level in assessed:
        if level is None:
            unknown += covers
            continue
        miles[level] += covers
        known += covers
        weighted += covers * int(level)
        worst = max(worst, level)
    return RouteSummary(
        route_index=route_index,
        distance_miles=distance_miles,
        duration_s=duration_s,
        miles_by_level=miles,
        average_risk=weighted / known if known else 0.0,
        max_level=worst,
        unknown_miles=unknown,
    )


def rank(summaries: list[RouteSummary]) -> list[RouteSummary]:
    return sorted(summaries, key=RouteSummary.sort_key)


def explain(best: RouteSummary, runner_up: RouteSummary | None) -> str:
    """One sentence on why `best` won, naming the first criterion that separated it."""
    if runner_up is None:
        return "Only one route was available."
    labels = [
        "fewer No Travel miles",
        "fewer Severe miles",
        "fewer High miles",
        "a lower average risk",
        "a shorter travel time",
    ]
    for label, a, b in zip(labels, best.sort_key(), runner_up.sort_key()):
        if a != b:
            return f"Recommended for {label} than the next best option."
    return "Tied with the next option on every criterion."
