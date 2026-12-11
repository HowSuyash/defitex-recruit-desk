"""Run the AI Evaluation Lab from the command line. Exits with status 1 if any case failed or errored."""

from django.core.management.base import BaseCommand, CommandError

from assistant import evals


class Command(BaseCommand):
    help = "Run the evaluation suite: guardrail (no API key needed), live (needs LLM_API_KEY) or all."

    def add_arguments(self, parser):
        parser.add_argument("--suite", default="guardrail", choices=["guardrail", "live", "all"])
        parser.add_argument("--case", action="append", dest="cases", help="Run only this case id (repeatable).")
        parser.add_argument("--verbose-checks", action="store_true", help="Print every check, not only failures.")

    def handle(self, *args, suite, cases, verbose_checks, **options):
        run = evals.run_suite(suite, case_ids=cases)
        results = list(run.results.all())
        if not results:
            raise CommandError("No cases matched.")
        marks = {"passed": "PASS", "failed": "FAIL", "error": "ERR ", "skipped": "SKIP"}
        for r in results:
            self.stdout.write(f"{marks[r.status]}  {r.case_id:<10} {r.title}  ({r.duration_ms} ms)")
            if r.error:
                self.stdout.write(f"        {r.error}")
            for c in r.checks:
                if verbose_checks or not c["passed"]:
                    self.stdout.write(f"        [{'x' if c['passed'] else ' '}] {c['name']}: {c['detail']}")
        s = run.summary
        self.stdout.write(
            f"\nRun #{run.id} ({run.model_name or 'no model'}): {s['passed']}/{s['ran']} cases passed, "
            f"{s['checks_passed']}/{s['checks_total']} checks passed, {s['skipped']} skipped"
            + (f", {s['errors']} errored (not run to the end, so not scored)." if s["errors"] else ".")
        )
        if s["failed"] or s["errors"]:
            raise SystemExit(1)
