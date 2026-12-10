from django.conf import settings
from django.db import models
from django.utils import timezone


class Role(models.TextChoices):
    ADMIN = "admin", "Admin"          # everything, including jobs and imports
    RECRUITER = "recruiter", "Recruiter"  # edits candidates on jobs they own
    VIEWER = "viewer", "Viewer"       # e.g. a hiring manager: read-only


class Profile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="profile")
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.VIEWER)

    def __str__(self):
        return f"{self.user.username} ({self.role})"


class Stage(models.TextChoices):
    APPLIED = "applied", "Applied"
    SCREENING = "screening", "Screening"
    INTERVIEW = "interview", "Interview"
    OFFER = "offer", "Offer"
    HIRED = "hired", "Hired"
    REJECTED = "rejected", "Rejected"


# The happy path, in order. "rejected" can be reached from any open stage.
STAGE_ORDER = [Stage.APPLIED, Stage.SCREENING, Stage.INTERVIEW, Stage.OFFER, Stage.HIRED]


class Job(models.Model):
    class Status(models.TextChoices):
        OPEN = "open", "Open"
        CLOSED = "closed", "Closed"

    title = models.CharField(max_length=200)
    department = models.CharField(max_length=100, blank=True)
    location = models.CharField(max_length=100, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    description = models.TextField(blank=True)
    # Structured requirements used by candidate matching. Filled in by a person,
    # optionally starting from the job-description analyser's suggestions.
    required_skills = models.CharField(max_length=500, blank=True, help_text="Comma-separated")
    preferred_skills = models.CharField(max_length=500, blank=True, help_text="Comma-separated")
    min_experience_years = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True)
    qualifications = models.CharField(max_length=300, blank=True, help_text="e.g. B.Tech in Computer Science")
    # The recruiter who owns this job. Only they (or an admin) may edit its candidates.
    recruiter = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="jobs"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["title"]

    def __str__(self):
        return self.title


class Candidate(models.Model):
    full_name = models.CharField(max_length=200)
    email = models.EmailField(unique=True, null=True, blank=True)
    phone = models.CharField(max_length=20, blank=True)
    job = models.ForeignKey(Job, null=True, blank=True, on_delete=models.SET_NULL, related_name="candidates")
    stage = models.CharField(max_length=20, choices=Stage.choices, default=Stage.APPLIED)
    experience_years = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True)
    # Days until the candidate can join. 0 = immediate, null = unknown.
    notice_period_days = models.PositiveIntegerField(null=True, blank=True)
    location = models.CharField(max_length=100, blank=True)
    skills = models.CharField(max_length=500, blank=True, help_text="Comma-separated")
    source = models.CharField(max_length=100, blank=True)
    applied_on = models.DateField(null=True, blank=True)
    education = models.CharField(max_length=300, blank=True, help_text="Degrees and qualifications")
    # Plain text of an uploaded resume, kept so matching can cite it. The file itself is not stored.
    resume_text = models.TextField(blank=True)
    notes = models.TextField(blank=True)
    # When the candidate entered their current stage; used to spot candidates stuck in a stage.
    stage_changed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]

    def save(self, *args, **kwargs):
        if self.stage_changed_at is None:
            self.stage_changed_at = timezone.now()
        super().save(*args, **kwargs)

    def __str__(self):
        return self.full_name


class Activity(models.Model):
    """Audit trail: every change to a candidate, who made it, and through which path."""

    class Via(models.TextChoices):
        UI = "ui", "App"
        ASSISTANT = "assistant", "Assistant (approved)"
        IMPORT = "import", "CSV import"

    candidate = models.ForeignKey(Candidate, on_delete=models.CASCADE, related_name="activities")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    via = models.CharField(max_length=20, choices=Via.choices, default=Via.UI)
    summary = models.CharField(max_length=300)
    changes = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name_plural = "activities"
