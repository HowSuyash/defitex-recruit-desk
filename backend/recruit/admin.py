from django.contrib import admin

from .models import Activity, Candidate, Job, Profile

admin.site.register(Profile)
admin.site.register(Activity)


@admin.register(Job)
class JobAdmin(admin.ModelAdmin):
    list_display = ["title", "department", "status", "recruiter"]


@admin.register(Candidate)
class CandidateAdmin(admin.ModelAdmin):
    list_display = ["full_name", "email", "job", "stage", "notice_period_days"]
    list_filter = ["stage", "job"]
    search_fields = ["full_name", "email"]
