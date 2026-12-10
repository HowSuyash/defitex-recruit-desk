from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("jobs", views.JobViewSet, basename="job")
router.register("candidates", views.CandidateViewSet, basename="candidate")

urlpatterns = [
    path("auth/login/", views.login),
    path("auth/me/", views.me),
    path("users/", views.users),
    path("stats/", views.stats),
    path("dashboard/", views.dashboard),
    path("activity/", views.activity_feed),
    path("import/candidates/", views.import_candidates),
    path("", include(router.urls)),
]
