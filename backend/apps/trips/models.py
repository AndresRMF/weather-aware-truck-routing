import uuid

from django.db import models


class Trip(models.Model):
    """A planned trip: what the driver asked for and the plan we computed, kept for sharing."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    origin_label = models.CharField(max_length=255)
    origin_lon = models.FloatField()
    origin_lat = models.FloatField()
    destination_label = models.CharField(max_length=255)
    destination_lon = models.FloatField()
    destination_lat = models.FloatField()
    departure = models.DateTimeField()
    load_lbs = models.PositiveIntegerField()
    interval_miles = models.PositiveSmallIntegerField()
    recommended_index = models.PositiveSmallIntegerField()
    plan = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.origin_label} → {self.destination_label} ({self.departure:%Y-%m-%d %H:%M})"
