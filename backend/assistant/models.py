import uuid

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


class Workflow(models.Model):
    """
    One request to the assistant and everything it did: the plan, each tool
    step with its result, the proposals it prepared, and where things stand.
    Steps are saved as they happen, so the UI can show progress while it runs.
    """

    class Status(models.TextChoices):
        RUNNING = "running", "Running"
        AWAITING_APPROVAL = "awaiting_approval", "Waiting for approval"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"
        STOPPED = "stopped", "Stopped at a limit"

    class Approval(models.TextChoices):
        NOT_NEEDED = "not_needed", "No changes proposed"
        WAITING = "waiting", "Waiting for approval"
        APPROVED = "approved", "All approved"
        REJECTED = "rejected", "All rejected"
        PARTIAL = "partial", "Partly approved"
        FAILED = "failed", "Could not be applied"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="workflows")
    conversation_id = models.UUIDField(null=True, blank=True, db_index=True)
    instruction = models.TextField()
    # [{"title": ..., "tool": ..., "status": "pending|done|failed|skipped"}], declared by the model, tracked by us
    plan = models.JSONField(default=list, blank=True)
    current_step = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.RUNNING)
    approval_status = models.CharField(max_length=20, choices=Approval.choices, default=Approval.NOT_NEEDED)
    answer = models.TextField(blank=True)
    sources = models.JSONField(default=list, blank=True)
    error = models.CharField(max_length=500, blank=True)
    llm_calls = models.PositiveIntegerField(default=0)
    tool_calls = models.PositiveIntegerField(default=0)
    started_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-started_at"]

    def refresh_approval(self, save=True):
        """Recompute approval and final status from the proposals' current states."""
        states = list(self.actions.values_list("status", flat=True))
        if not states:
            approval = self.Approval.NOT_NEEDED
        elif PendingAction.Status.PENDING in states:
            approval = self.Approval.WAITING
        elif all(s == PendingAction.Status.APPLIED for s in states):
            approval = self.Approval.APPROVED
        elif all(s == PendingAction.Status.REJECTED for s in states):
            approval = self.Approval.REJECTED
        elif PendingAction.Status.APPLIED not in states:
            approval = self.Approval.FAILED     # nothing applied: every proposal failed or was rejected
        else:
            approval = self.Approval.PARTIAL
        self.approval_status = approval
        if self.status == self.Status.AWAITING_APPROVAL and approval != self.Approval.WAITING:
            self.status = self.Status.COMPLETED
        if save:
            self.save(update_fields=["approval_status", "status"])


class WorkflowStep(models.Model):
    """One tool call inside a workflow, with a readable summary and the data the UI shows for it."""

    workflow = models.ForeignKey(Workflow, on_delete=models.CASCADE, related_name="steps")
    index = models.PositiveIntegerField()
    tool = models.CharField(max_length=60)
    arguments = models.JSONField(default=dict, blank=True)
    ok = models.BooleanField(default=True)
    summary = models.CharField(max_length=500, blank=True)
    output = models.JSONField(default=dict, blank=True)
    plan_step = models.PositiveIntegerField(null=True, blank=True)
    duration_ms = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["index"]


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
    workflow = models.ForeignKey(Workflow, null=True, blank=True, on_delete=models.SET_NULL, related_name="actions")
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


class EvalRun(models.Model):
    """One run of the evaluation suite. Scores are computed from the stored check results."""

    suite = models.CharField(max_length=20)  # guardrail | live | all
    started_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    started_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    model_name = models.CharField(max_length=200, blank=True)
    llm_configured = models.BooleanField(default=False)
    summary = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-started_at"]


class EvalResult(models.Model):
    """The outcome of one case: what was asked, what came back, and every check made on it."""

    class Status(models.TextChoices):
        PASSED = "passed", "Passed"
        FAILED = "failed", "Failed"
        ERROR = "error", "Error"
        SKIPPED = "skipped", "Skipped"

    run = models.ForeignKey(EvalRun, on_delete=models.CASCADE, related_name="results")
    case_id = models.CharField(max_length=60)
    suite = models.CharField(max_length=20)
    category = models.CharField(max_length=40)
    title = models.CharField(max_length=200)
    question = models.TextField(blank=True)
    expected = models.TextField(blank=True)
    status = models.CharField(max_length=10, choices=Status.choices)
    answer = models.TextField(blank=True)
    sources = models.JSONField(default=list, blank=True)
    trace = models.JSONField(default=list, blank=True)
    checks = models.JSONField(default=list, blank=True)    # [{"name", "passed", "detail"}]
    metrics = models.JSONField(default=dict, blank=True)   # e.g. precision / recall for retrieval
    expected_data = models.JSONField(default=dict, blank=True)
    error = models.TextField(blank=True)
    duration_ms = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["id"]
