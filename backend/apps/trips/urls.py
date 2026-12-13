from django.urls import path

from .views.trips import GeocodeView, TripCreateView, TripDetailView

urlpatterns = [
    path("trips/", TripCreateView.as_view(), name="trip-create"),
    path("trips/<uuid:pk>/", TripDetailView.as_view(), name="trip-detail"),
    path("geocode/", GeocodeView.as_view(), name="geocode"),
]
