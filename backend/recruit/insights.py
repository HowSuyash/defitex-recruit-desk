"""
Pipeline health, computed from live data. Used by the dashboard and by the
assistant's tools, so both always agree.
"""

from datetime import timedelta

from django.db.models import Count, Q
from django.utils import timezone

from .models import Candidate, Job, Stage

OPEN_STAGES = [Stage.APPLIED, Stage.SCREENING, Stage.INTERVIEW, Stage.OFFER]
MIN_ACTIVE_CANDIDATES = 3   # an open job with fewer active candidates than this needs sourcing
STUCK_AFTER_DAYS = 14       # an open candidate with no stage change for this long is "stuck"


def pipeline_summary(min_active: int = MIN_ACTIVE_CANDIDATES) -> dict:
    by_stage = dict(Candidate.objects.values_list("stage").annotate(n=Count("id")))
    jobs = []
    for job in Job.objects.select_related("recruiter").annotate(
        active=Count("candidates", filter=Q(candidates__stage__in=OPEN_STAGES)),
        interviewing=Count("candidates", filter=Q(candidates__stage__in=[Stage.INTERVIEW, Stage.OFFER])),
        hired=Count("candidates", filter=Q(candidates__stage=Stage.HIRED)),
    ):
        flags = []
        if job.status == Job.Status.OPEN:
            if job.active < min_active:
                flags.append(f"only {job.active} active candidate(s); fewer than {min_active}")
            if job.active and not job.interviewing:
                flags.append("nobody at interview or offer yet")
            if not (job.required_skills or job.preferred_skills):
                flags.append("no skill requirements set, so candidates can't be matched")
        jobs.append({
            "job_id": job.id, "title": job.title, "status": job.status,
            "recruiter": job.recruiter.username if job.recruiter else None,
            "active": job.active, "interviewing": job.interviewing, "hired": job.hired, "flags": flags,
        })
    return {
        "total": sum(by_stage.values()),
        "by_stage": {s: by_stage.get(s, 0) for s in Stage.values},
        "open_jobs": sum(1 for j in jobs if j["status"] == Job.Status.OPEN),
        "jobs": jobs,
        "jobs_needing_candidates": [j for j in jobs if j["status"] == Job.Status.OPEN and j["active"] < min_active],
        "min_active": min_active,
    }


def stuck_candidates(days: int = STUCK_AFTER_DAYS, stage: str | None = None) -> list[dict]:
    """Open candidates whose stage hasn't changed for at least `days` days, longest-waiting first."""
    cutoff = timezone.now() - timedelta(days=days)
    qs = Candidate.objects.select_related("job").filter(stage__in=OPEN_STAGES, stage_changed_at__lte=cutoff)
    if stage:
        qs = qs.filter(stage=stage)
    now = timezone.now()
    return [
        {
            "candidate_id": c.id, "name": c.full_name, "stage": c.stage,
            "job": c.job.title if c.job else None, "job_id": c.job_id,
            "days_in_stage": (now - c.stage_changed_at).days,
            "since": c.stage_changed_at.date().isoformat(),
        }
        for c in qs.order_by("stage_changed_at")
    ]


def recruitment_summary(days: int = 30, job_id: int | None = None) -> dict:
    """
    What happened in the last `days` days, and where things stand now: for the
    whole pipeline or one job. Every number is a count from the database.
    """
    from .models import Activity

    since = timezone.now() - timedelta(days=days)
    candidates = Candidate.objects.all()
    activity = Activity.objects.filter(created_at__gte=since)
    if job_id is not None:
        candidates = candidates.filter(job_id=job_id)
        activity = activity.filter(candidate__job_id=job_id)

    moves = {}
    for changes in activity.values_list("changes", flat=True):
        stage = (changes or {}).get("stage")
        if isinstance(stage, list) and len(stage) == 2:
            moves[stage[1]] = moves.get(stage[1], 0) + 1
    by_stage = dict(candidates.values_list("stage").annotate(n=Count("id")))
    stuck = [s for s in stuck_candidates() if job_id is None or s["job_id"] == job_id]
    return {
        "days": days,
        "job_id": job_id,
        "since": since.date().isoformat(),
        "total": sum(by_stage.values()),
        "active": candidates.filter(stage__in=OPEN_STAGES).count(),
        "by_stage": {s: by_stage.get(s, 0) for s in Stage.values},
        "added_in_period": candidates.filter(created_at__gte=since).count(),
        "moves_in_period": moves,           # stage -> how many candidates were moved into it
        "changes_in_period": activity.count(),
        "stuck_count": len(stuck),
        "stuck_after_days": STUCK_AFTER_DAYS,
    }
