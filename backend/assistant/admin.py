from django.contrib import admin

from .models import Document, DocumentChunk, PendingAction

admin.site.register(Document)
admin.site.register(DocumentChunk)


@admin.register(PendingAction)
class PendingActionAdmin(admin.ModelAdmin):
    list_display = ["id", "candidate", "requested_by", "status", "created_at"]
    list_filter = ["status"]
