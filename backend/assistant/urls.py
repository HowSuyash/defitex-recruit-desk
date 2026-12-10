from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import eval_views, views

router = DefaultRouter()
router.register("documents", views.DocumentViewSet, basename="document")
router.register("actions", views.PendingActionViewSet, basename="action")
router.register("workflows", views.WorkflowViewSet, basename="workflow")

urlpatterns = [
    path("chat/", views.chat),
    path("evals/cases/", eval_views.eval_cases),
    path("evals/runs/", eval_views.eval_runs),
    path("evals/runs/<int:pk>/", eval_views.eval_run_detail),
    path("evals/run/", eval_views.eval_run_start),
    path("", include(router.urls)),
]
