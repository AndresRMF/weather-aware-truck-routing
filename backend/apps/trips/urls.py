from django.urls import path

from .views.trips import GeocodeView, TripCreateView, TripDetailView, TripHeatmapView

urlpatterns = [
    path("trips/", TripCreateView.as_view(), name="trip-create"),
    path("trips/<uuid:pk>/", TripDetailView.as_view(), name="trip-detail"),
    path("trips/<uuid:pk>/heatmap/", TripHeatmapView.as_view(), name="trip-heatmap"),
    path("geocode/", GeocodeView.as_view(), name="geocode"),
]
