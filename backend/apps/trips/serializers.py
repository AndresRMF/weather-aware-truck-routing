from django.utils import timezone
from rest_framework import serializers

from .constants import SAMPLING_INTERVALS_MILES
from .models import Trip

MAX_LOAD_LBS = 200_000


class PlaceSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=255)
    lon = serializers.FloatField(min_value=-180, max_value=180)
    lat = serializers.FloatField(min_value=-90, max_value=90)


class TripRequestSerializer(serializers.Serializer):
    origin = PlaceSerializer()
    destination = PlaceSerializer()
    departure = serializers.DateTimeField()
    load_lbs = serializers.IntegerField(min_value=0, max_value=MAX_LOAD_LBS)
    interval_miles = serializers.ChoiceField(choices=SAMPLING_INTERVALS_MILES)

    def validate_departure(self, value):
        now = timezone.now()
        if value < now - timezone.timedelta(hours=1):
            raise serializers.ValidationError("Departure can't be in the past.")
        if value > now + timezone.timedelta(hours=48):
            raise serializers.ValidationError(
                "Departure must be within the next 48 hours (forecast window)."
            )
        return value

    def validate(self, attrs):
        o, d = attrs["origin"], attrs["destination"]
        if abs(o["lon"] - d["lon"]) < 1e-4 and abs(o["lat"] - d["lat"]) < 1e-4:
            raise serializers.ValidationError("Origin and destination are the same place.")
        return attrs


class TripSerializer(serializers.ModelSerializer):
    class Meta:
        model = Trip
        fields = ["id", "origin_label", "destination_label", "departure", "load_lbs",
                  "interval_miles", "recommended_index", "plan", "created_at"]
