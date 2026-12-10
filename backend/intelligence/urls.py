from django.urls import path

from . import views

urlpatterns = [
    path("jobs/<int:job_id>/ranking/", views.ranking),
    path("match/", views.match),
    path("compare/", views.compare),
    path("candidates/<int:candidate_id>/suggested-jobs/", views.suggested_jobs),
    path("analyze-job/", views.analyze_job),
    path("resume/parse/", views.parse_resume_view),
]
