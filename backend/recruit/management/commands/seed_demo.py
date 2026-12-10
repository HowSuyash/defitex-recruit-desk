"""
Load demo data: four users (one per role), the jobs in sample_data/jobs.json
(with descriptions and requirements), the messy sample CSV (cleaned through the
real importer) and the sample hiring policy.

    python manage.py seed_demo          # safe to re-run; skips what already exists
    python manage.py seed_demo --reset  # wipe candidates, jobs, documents, proposals, workflows and eval runs first
    python manage.py seed_demo --skip-csv  # leave the CSV for you to import in the app
"""

import json
from datetime import datetime, time
from pathlib import Path

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.utils import timezone

from assistant.models import Document, EvalRun, PendingAction, Workflow
from assistant.views import ingest_document
from recruit.importer import run_import
from recruit.models import Candidate, Job, Profile, Role

SAMPLE_DIR = Path(settings.BASE_DIR).parent / "sample_data"
PASSWORD = "demo1234"

USERS = [
    ("admin", "Asha", Role.ADMIN),
    ("riya", "Riya", Role.RECRUITER),
    ("kabir", "Kabir", Role.RECRUITER),
    ("meera", "Meera", Role.VIEWER),
]



class Command(BaseCommand):
    help = "Load demo users, jobs, candidates (from the messy CSV) and the sample hiring policy."

    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true", help="Delete existing demo data first.")
        parser.add_argument("--skip-csv", action="store_true", help="Don't import the sample CSV.")

    def handle(self, *args, reset=False, skip_csv=False, **options):
        User = get_user_model()
        if reset:
            PendingAction.objects.all().delete()
            Workflow.objects.all().delete()
            Candidate.objects.all().delete()
            Job.objects.all().delete()
            Document.objects.all().delete()
            EvalRun.objects.all().delete()
            self.stdout.write("Cleared candidates, jobs, documents, proposals, assistant workflows and evaluation runs.")

        users = {}
        for username, first_name, role in USERS:
            user, created = User.objects.get_or_create(username=username, defaults={"first_name": first_name})
            if created:
                user.set_password(PASSWORD)
                user.is_staff = role == Role.ADMIN
                user.is_superuser = role == Role.ADMIN
                user.save()
            Profile.objects.update_or_create(user=user, defaults={"role": role})
            users[username] = user

        for spec in json.loads((SAMPLE_DIR / "jobs.json").read_text(encoding="utf-8")):
            Job.objects.update_or_create(title=spec["title"], defaults={
                "department": spec["department"], "location": spec["location"],
                "recruiter": users.get(spec["owner"]), "description": spec["description"],
                "required_skills": spec["required_skills"], "preferred_skills": spec["preferred_skills"],
                "min_experience_years": spec["min_experience_years"], "qualifications": spec["qualifications"],
            })

        if skip_csv:
            self.stdout.write("Skipped the CSV: import sample_data/candidates_messy.csv yourself on the Import page.")
        else:
            csv_text = (SAMPLE_DIR / "candidates_messy.csv").read_text(encoding="utf-8")
            report = run_import(users["admin"], csv_text, commit=True)
            c = report["counts"]
            self.stdout.write(
                f"CSV import: {report['will_import']} imported ({c['fixed']} needed fixes), "
                f"{c['merged']} duplicates merged, {c['skipped']} skipped."
            )
            # Demo only: a fresh import has everyone entering their stage today, so
            # nobody could look "stuck". Pretend each imported candidate entered their
            # current stage on their application date, which gives the pipeline some age.
            for candidate in Candidate.objects.filter(applied_on__isnull=False):
                entered = timezone.make_aware(datetime.combine(candidate.applied_on, time(10)))
                Candidate.objects.filter(pk=candidate.pk).update(stage_changed_at=entered)

        if not Document.objects.filter(filename="hiring_policy.md").exists():
            policy = (SAMPLE_DIR / "hiring_policy.md").read_bytes()
            ingest_document(users["admin"], "Hiring Policy", "hiring_policy.md", policy)
            self.stdout.write("Uploaded hiring_policy.md.")

        self.stdout.write(self.style.SUCCESS(
            f"Demo ready. Log in as admin, riya, kabir or meera with password '{PASSWORD}'."
        ))
