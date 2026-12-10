from django.contrib import admin

from .models import Document, DocumentChunk, EvalResult, EvalRun, PendingAction

admin.site.register(Document)
admin.site.register(DocumentChunk)


@admin.register(PendingAction)
class PendingActionAdmin(admin.ModelAdmin):
    list_display = ["id", "candidate", "requested_by", "status", "created_at"]
    list_filter = ["status"]


@admin.register(EvalRun)
class EvalRunAdmin(admin.ModelAdmin):
    list_display = ["id", "suite", "model_name", "started_by", "started_at"]


admin.site.register(EvalResult)
