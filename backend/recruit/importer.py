"""Turn cleaned CSV rows into Candidate records. Preview first, then commit."""

import re

from django.db import transaction

from .cleaning import clean_csv
from .models import Activity, Candidate, Job

CANDIDATE_FIELDS = ["full_name", "email", "phone", "stage", "experience_years", "notice_period_days",
                    "location", "skills", "source", "applied_on", "education", "notes"]


def _title_key(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", title.lower()).strip()


def run_import(user, text: str, commit: bool) -> dict:
    """
    Clean `text` and report what would happen to every row. With commit=True, save it.

    Existing candidates (same email or phone) are never overwritten by an import:
    that row is reported as skipped so a person can decide.
    """
    results, file_notes = clean_csv(text)
    jobs = {_title_key(j.title): j for j in Job.objects.all()}
    new_jobs: dict[str, str] = {}

    with transaction.atomic():
        for result in results:
            if result.status in ("skipped", "merged"):
                continue
            data = result.data
            existing = None
            if data.get("email"):
                existing = Candidate.objects.filter(email=data["email"]).first()
            if not existing and data.get("phone"):
                existing = Candidate.objects.filter(phone=data["phone"]).first()
            if existing:
                result.status, result.reason = "skipped", f"already in the app as candidate #{existing.pk}"
                continue

            title = data.get("job_title", "")
            job = None
            if title:
                key = _title_key(title)
                job = jobs.get(key)
                if job is None:
                    new_jobs.setdefault(key, title)
                    result.notes.append(f"job '{title}' not found; a new job will be created")
                    if commit:
                        job = Job.objects.create(title=title)
                        jobs[key] = job

            if commit:
                candidate = Candidate.objects.create(
                    job=job, **{f: data[f] for f in CANDIDATE_FIELDS if data.get(f) not in (None, "")}
                )
                Activity.objects.create(
                    candidate=candidate, actor=user, via=Activity.Via.IMPORT,
                    summary="Imported from CSV", changes={"row": result.row, "fixes": result.notes},
                )
                result.data["id"] = candidate.pk
        if not commit:
            transaction.set_rollback(True)

    counts = {s: sum(1 for r in results if r.status == s) for s in ("ok", "fixed", "merged", "skipped")}
    return {
        "committed": commit,
        "counts": counts,
        "will_import": counts["ok"] + counts["fixed"],
        "new_jobs": sorted(new_jobs.values()),
        "file_notes": file_notes,
        "rows": [
            {
                "row": r.row,
                "status": r.status,
                "reason": r.reason,
                "notes": r.notes,
                "data": {k: (str(v) if v is not None else None) for k, v in r.data.items()},
            }
            for r in results
        ],
    }
