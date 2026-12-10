from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("documents", views.DocumentViewSet, basename="document")
router.register("actions", views.PendingActionViewSet, basename="action")

urlpatterns = [
    path("chat/", views.chat),
    path("", include(router.urls)),
]
