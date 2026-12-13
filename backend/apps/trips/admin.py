from django.contrib import admin

from .models import Trip


@admin.register(Trip)
class TripAdmin(admin.ModelAdmin):
    list_display = ("origin_label", "destination_label", "departure", "load_lbs", "created_at")
    readonly_fields = ("plan",)
