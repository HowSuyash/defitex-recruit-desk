"""
Load demo data: four users (one per role), four jobs, the messy sample CSV
(cleaned through the real importer) and the sample hiring policy.

    python manage.py seed_demo          # safe to re-run; skips what already exists
    python manage.py seed_demo --reset  # wipe candidates, jobs, documents and proposals first
    python manage.py seed_demo --skip-csv  # leave the CSV for you to import in the app
"""

from pathlib import Path

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from assistant.models import Document, PendingAction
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

JOBS = [
    ("Backend Engineer (Django)", "Engineering", "Gurgaon", "riya"),
    ("Frontend Developer (React)", "Engineering", "Gurgaon", "kabir"),
    ("Data Analyst", "Analytics", "Noida", "riya"),
    ("HR Executive", "People", "Gurgaon", "kabir"),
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
            Candidate.objects.all().delete()
            Job.objects.all().delete()
            Document.objects.all().delete()
            self.stdout.write("Cleared candidates, jobs, documents and proposals.")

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

        for title, department, location, owner in JOBS:
            Job.objects.get_or_create(
                title=title, defaults={"department": department, "location": location, "recruiter": users[owner]}
            )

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

        if not Document.objects.filter(filename="hiring_policy.md").exists():
            policy = (SAMPLE_DIR / "hiring_policy.md").read_bytes()
            ingest_document(users["admin"], "Hiring Policy", "hiring_policy.md", policy)
            self.stdout.write("Uploaded hiring_policy.md.")

        self.stdout.write(self.style.SUCCESS(
            f"Demo ready. Log in as admin, riya, kabir or meera with password '{PASSWORD}'."
        ))
