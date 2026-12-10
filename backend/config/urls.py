from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("recruit.urls")),
    path("api/assistant/", include("assistant.urls")),
    path("api/intelligence/", include("intelligence.urls")),
]
