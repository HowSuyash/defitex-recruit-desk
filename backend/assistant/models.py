from django.conf import settings
from django.db import models

from recruit.models import Candidate


class Document(models.Model):
    """An uploaded policy or reference document the assistant can search."""

    title = models.CharField(max_length=200)
    filename = models.CharField(max_length=255)
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.title


class DocumentChunk(models.Model):
    """A searchable passage of a document. Citations point at chunks, not whole files."""

    document = models.ForeignKey(Document, on_delete=models.CASCADE, related_name="chunks")
    index = models.PositiveIntegerField()
    heading = models.CharField(max_length=300, blank=True)
    text = models.TextField()

    class Meta:
        ordering = ["document_id", "index"]
        unique_together = [("document", "index")]


class PendingAction(models.Model):
    """
    A change the assistant proposed. Nothing happens to the candidate until the
    user who asked approves it, and the server re-checks permissions at that moment.
    """

    class Status(models.TextChoices):
        PENDING = "pending", "Waiting for approval"
        APPLIED = "applied", "Approved and applied"
        REJECTED = "rejected", "Rejected by user"
        FAILED = "failed", "Could not be applied"

    candidate = models.ForeignKey(Candidate, on_delete=models.CASCADE, related_name="pending_actions")
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    # {"stage": "interview", "notice_period_days": 30, "append_note": "..."}
    changes = models.JSONField()
    # Values at proposal time, so the approval card can show old → new and we can
    # refuse to apply if someone else changed the candidate in between.
    previous = models.JSONField(default=dict)
    reason = models.CharField(max_length=500, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    error = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
