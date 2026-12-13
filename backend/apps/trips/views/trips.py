import logging

from rest_framework import status
from rest_framework.generics import RetrieveAPIView
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.trips.models import Trip
from apps.trips.serializers import TripRequestSerializer, TripSerializer
from apps.trips.services import planner
from apps.trips.services.routing import RoutingError, geocode
from apps.trips.services.weather import WeatherError

log = logging.getLogger(__name__)


class TripCreateView(APIView):
    """POST a trip request → compute routes, weather and risk → store and return the plan."""

    def post(self, request):
        ser = TripRequestSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        o, d = data["origin"], data["destination"]
        req = planner.TripRequest(
            origin=(o["lon"], o["lat"]),
            destination=(d["lon"], d["lat"]),
            departure=data["departure"],
            load_lbs=data["load_lbs"],
            interval_miles=data["interval_miles"],
        )
        try:
            plan = planner.plan(req)
        except (RoutingError, WeatherError) as exc:
            log.warning("trip planning failed: %s", exc)
            return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)

        trip = Trip.objects.create(
            origin_label=o["label"], origin_lon=o["lon"], origin_lat=o["lat"],
            destination_label=d["label"], destination_lon=d["lon"], destination_lat=d["lat"],
            departure=data["departure"], load_lbs=data["load_lbs"],
            interval_miles=data["interval_miles"],
            recommended_index=plan["recommended_index"], plan=plan,
        )
        return Response(TripSerializer(trip).data, status=status.HTTP_201_CREATED)


class TripDetailView(RetrieveAPIView):
    queryset = Trip.objects.all()
    serializer_class = TripSerializer


class GeocodeView(APIView):
    def get(self, request):
        q = (request.query_params.get("q") or "").strip()
        if len(q) < 3:
            return Response([])
        try:
            return Response(geocode(q))
        except RoutingError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
