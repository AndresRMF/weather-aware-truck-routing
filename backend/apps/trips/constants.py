"""Risk thresholds and recommendation constants, straight from the assessment brief.

Every band is lower-bound inclusive: a value equal to a band's lower edge belongs to that band.
The brief writes the bands as "25–34", "0.10–0.25", "0.25–0.50"...; adjacent bands share an edge
(0.25 appears in both Moderate and High), so we resolve shared edges upward, to the more cautious
level. Rain/snow use ">1.00" / ">3.0" for No Travel, so exactly 1.00 in/hr rain is Severe.
"""

from enum import IntEnum


class RiskLevel(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def label(self) -> str:
        return self.name.replace("_", " ").title()


# (lower_bound, level), checked from the top band down.
WIND_MPH_BANDS = [
    (55.0, RiskLevel.NO_TRAVEL),
    (45.0, RiskLevel.SEVERE),
    (35.0, RiskLevel.HIGH),
    (25.0, RiskLevel.MODERATE),
]

# Rain and snow: (lower_bound, level, strict). strict=True means "greater than" (No Travel is ">1.00").
RAIN_IN_HR_BANDS = [
    (1.00, RiskLevel.NO_TRAVEL, True),
    (0.50, RiskLevel.SEVERE, False),
    (0.25, RiskLevel.HIGH, False),
    (0.10, RiskLevel.MODERATE, False),
]

SNOW_IN_HR_BANDS = [
    (3.0, RiskLevel.NO_TRAVEL, True),
    (2.0, RiskLevel.SEVERE, False),
    (1.0, RiskLevel.HIGH, False),
    (0.5, RiskLevel.MODERATE, False),
]

# Load rules (wind band + load) → escalated level.
LOAD_RULE_NO_TRAVEL_WIND_MPH = 45.0  # 45–54 mph
LOAD_RULE_NO_TRAVEL_MIN_LBS = 30_000  # > 30,000 lb
LOAD_RULE_SEVERE_WIND_MPH = 35.0  # 35–44 mph
LOAD_RULE_SEVERE_MIN_LBS = 40_000  # > 40,000 lb

SAMPLING_INTERVALS_MILES = (10, 25, 50)
ROUTE_OPTIONS = 3
FORECAST_HORIZON_HOURS = 48

METERS_PER_MILE = 1609.344
LBS_PER_TONNE = 2204.62

# Miles are compared at 0.1 mi resolution so float noise never decides a recommendation.
MILES_PRECISION = 1
