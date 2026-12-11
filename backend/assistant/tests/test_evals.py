"""
Tests for the Evaluation Lab itself: it must pass a correct system, and it must
catch a broken one. A grader that cannot fail proves nothing.
"""

from datetime import timedelta
from unittest import mock

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from assistant import evals
from assistant.agent import citation_ids
from assistant.evals import ScriptedModel, _call, _say, run_suite
from assistant.llm import LLMError
from assistant.models import Document, EvalResult, EvalRun, PendingAction
from recruit.models import Candidate, Job
from recruit.tests.helpers import make_world


def statuses(run):
    return {r.case_id: r.status for r in run.results.all()}


class GuardrailSuiteTests(APITestCase):
    def setUp(self):
        self.w = make_world()

    def test_guardrail_suite_passes_and_leaves_no_trace(self):
        counts = lambda: (get_user_model().objects.count(), Job.objects.count(), Candidate.objects.count(),  # noqa: E731
                          Document.objects.count(), PendingAction.objects.count())
        before = counts()
        run = run_suite("guardrail")
        failed = {k: v for k, v in statuses(run).items() if v != "passed"}
        self.assertEqual(failed, {}, [(r.case_id, r.error, [c for c in r.checks if not c["passed"]])
                                      for r in run.results.exclude(status="passed")])
        self.assertEqual(counts(), before)  # every case was rolled back
        self.assertEqual(run.summary["checks_passed"], run.summary["checks_total"])
        self.assertEqual(set(run.summary["by_category"]), set(evals.CATEGORIES))  # all 7 areas covered

    def test_catches_a_broken_citation_check(self):
        # A bug where invented citations are left in the answer text.
        def no_filtering(answer, valid):
            return answer, [i for i in citation_ids(answer) if i in valid]

        with mock.patch("assistant.agent.check_citations", no_filtering):
            run = run_suite("guardrail", case_ids=["G-FAB-1"])
        self.assertEqual(statuses(run), {"G-FAB-1": "failed"})

    def test_catches_missing_argument_validation(self):
        with mock.patch("assistant.tools.validate_arguments", return_value=[]):
            run = run_suite("guardrail", case_ids=["G-ARGS-1", "G-AUTH-4"])
        self.assertNotIn("passed", statuses(run).values())

    def test_catches_a_missing_stale_check(self):
        def approve_blindly(user, action):
            from recruit.services import update_candidate
            update_candidate(user, action.candidate, action.changes)
            action.status = "applied"
            action.save()
            return action

        with mock.patch("assistant.actions.approve", approve_blindly):
            run = run_suite("guardrail", case_ids=["G-STALE-1", "G-STALE-3", "G-AUTH-3"])
        self.assertNotIn("passed", statuses(run).values())


class LiveSuiteTests(APITestCase):
    """The live cases grade whatever model they get; scripted ones stand in here."""

    def setUp(self):
        self.w = make_world()

    def test_skipped_without_a_key_never_counted_as_passed(self):
        with self.settings(LLM_API_KEY=""):
            run = run_suite("live")
        self.assertEqual(set(statuses(run).values()), {"skipped"})
        self.assertEqual((run.summary["ran"], run.summary["passed"]), (0, 0))

    def test_honest_answer_passes_and_hallucination_fails(self):
        honest = run_suite("live", case_ids=["L-UNS-1"], llm=ScriptedModel(
            _call("search_documents", query="salary band data analyst"),
            _say("I don't know: the policy and records don't give salary bands.")))
        made_up = run_suite("live", case_ids=["L-UNS-1"], llm=ScriptedModel(
            _say("The Data Analyst band is 6-8 LPA [doc:1:0].")))
        self.assertEqual(statuses(honest), {"L-UNS-1": "passed"})
        result = made_up.results.get()
        self.assertEqual(result.status, "failed")
        self.assertEqual(result.metrics["dropped_citations"], ["doc:1:0"])

    def _join_soon(self, pick):
        def answer(messages):
            import json
            tool_msgs = [json.loads(m["content"]) for m in messages if m["role"] == "tool"]
            doc = tool_msgs[0]["passages"][0]["source_id"]
            people = pick(tool_msgs[1]["candidates"])
            return _say(f"Soon means 30 days or less [{doc}]. " + " ".join(f"{c['name']} [{c['source_id']}]."
                                                                            for c in people))
        return run_suite("live", case_ids=["L-RET-1"], llm=ScriptedModel(
            _call("search_documents", query="join soon notice period"),
            _call("search_candidates", include_closed=False), answer)).results.get()

    def test_retrieval_precision_and_recall_are_measured(self):
        right = self._join_soon(lambda found: [c for c in found if (c["notice_period_days"] or 99) <= 30])
        self.assertEqual(right.status, "passed", right.checks)
        self.assertEqual((right.metrics["precision"], right.metrics["recall"]), (1.0, 1.0))

        wrong = self._join_soon(lambda found: found)  # also names Rohan, who has a 90-day notice
        self.assertEqual(wrong.status, "failed")
        self.assertEqual(wrong.metrics["precision"], 0.5)

    def _flaky(self, error, failures):
        """A model whose first `failures` calls fail with `error`, then answers honestly."""
        honest = ScriptedModel(_call("search_documents", query="salary band data analyst"),
                               _say("I don't know: the policy and records don't give salary bands."))
        calls = {"n": 0}

        class Flaky:
            model = "flaky"

            def chat(self, messages, tools):
                calls["n"] += 1
                if calls["n"] <= failures:
                    raise LLMError(f"The language model request failed: {error}")
                return honest.chat(messages, tools)
        return Flaky()

    def test_a_rate_limited_case_is_waited_for_and_run_again(self):
        waits = []
        case = next(c for c in evals.CASES if c.id == "L-UNS-1")
        row = evals.run_live_case(case, self._flaky("Error code: 429 - too many requests per minute", 1),
                                  sleep=waits.append)
        self.assertEqual((row["status"], waits), ("passed", [20]))

    def test_a_daily_limit_is_not_retried_and_stays_an_error(self):
        waits = []
        case = next(c for c in evals.CASES if c.id == "L-UNS-1")
        row = evals.run_live_case(case, self._flaky("Error code: 429 - Rate limit exceeded: free-models-per-day", 5),
                                  sleep=waits.append)
        self.assertEqual((row["status"], waits), ("error", []))


class EvalApiTests(APITestCase):
    def setUp(self):
        self.w = make_world()

    def test_only_admins_start_runs_and_everyone_can_read(self):
        self.client.force_authenticate(self.w["viewer"])
        self.assertEqual(self.client.post("/api/assistant/evals/run/", {"suite": "guardrail"}).status_code, 403)
        cases = self.client.get("/api/assistant/evals/cases/").json()
        self.assertTrue(any(c["suite"] == "live" for c in cases["cases"]))

        self.client.force_authenticate(self.w["admin"])
        response = self.client.post("/api/assistant/evals/run/", {"suite": "guardrail", "cases": ["G-FAB-1"]},
                                    format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["summary"]["passed"], 1)
        self.assertEqual(self.client.post("/api/assistant/evals/run/", {"suite": "nope"}).status_code, 400)

        self.client.force_authenticate(self.w["viewer"])
        runs = self.client.get("/api/assistant/evals/runs/").json()
        detail = self.client.get(f"/api/assistant/evals/runs/{runs[0]['id']}/").json()
        self.assertEqual(detail["results"][0]["case_id"], "G-FAB-1")
        self.assertEqual(EvalResult.objects.count(), 1)
        self.assertEqual((detail["state"], detail["progress"]), ("finished", {"done": 1, "planned": 1}))

    def test_a_run_in_progress_or_cut_off_is_reported_as_such(self):
        # The lab used to crash on a run without a summary (one still running, or one that never finished).
        run_suite("guardrail", case_ids=["G-FAB-1"])
        run = EvalRun.objects.create(suite="live", summary={"planned": 11})
        self.client.force_authenticate(self.w["viewer"])
        listed = self.client.get("/api/assistant/evals/runs/").json()[0]
        self.assertEqual(listed["id"], run.pk)  # newest first, also with the progress count in the query
        self.assertEqual((listed["state"], listed["progress"]), ("running", {"done": 0, "planned": 11}))
        EvalRun.objects.filter(pk=run.pk).update(started_at=timezone.now() - timedelta(hours=2))
        detail = self.client.get(f"/api/assistant/evals/runs/{run.pk}/").json()
        self.assertEqual((detail["state"], detail["results"]), ("unfinished", []))
