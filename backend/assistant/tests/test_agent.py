"""
Agent tests use a scripted fake model, so they are fast, free and deterministic.
They test our side of the contract: tools, citation checks, "I don't know",
and that nothing changes without approval.
"""

import json
from unittest import mock

from django.test import TestCase
from rest_framework.test import APITestCase

from assistant.agent import DONT_KNOW, check_citations, run_agent
from assistant.llm import LLMReply, ToolCall
from assistant.models import PendingAction
from assistant.views import ingest_document
from recruit.models import Activity
from recruit.tests.helpers import make_world

POLICY = b"""# Hiring Policy
## Notice period
A candidate can join soon if their notice period is 30 days or less.
## Referral bonus
Engineering referrals earn INR 25,000 after 90 days.
"""


class FakeLLM:
    """Replays a script of replies. A callable step receives the messages so far."""

    def __init__(self, *steps):
        self.steps = list(steps)
        self.calls = []

    def chat(self, messages, tools):
        self.calls.append([dict(m) for m in messages])
        step = self.steps.pop(0)
        return step(messages) if callable(step) else step


def call(name, **args):
    return LLMReply(tool_calls=[ToolCall(id=f"call_{name}", name=name, arguments=json.dumps(args))])


def answer(text):
    return LLMReply(content=text)


def last_tool_result(messages):
    return json.loads([m for m in messages if m["role"] == "tool"][-1]["content"])


class CitationCheckTests(TestCase):
    def test_keeps_real_ids_and_drops_invented_ones(self):
        text, cited = check_citations("Priya [candidate:1] and Bob [candidate:99].", {"candidate:1"})
        self.assertEqual(text, "Priya [candidate:1] and Bob.")
        self.assertEqual(cited, ["candidate:1"])

    def test_splits_grouped_citations_and_ignores_normal_brackets(self):
        text, cited = check_citations("See [candidate:1, doc:2:0] [note]", {"candidate:1", "doc:2:0"})
        self.assertEqual(text, "See [candidate:1][doc:2:0] [note]")
        self.assertEqual(cited, ["candidate:1", "doc:2:0"])


class AgentAnswerTests(TestCase):
    def setUp(self):
        self.w = make_world()
        self.doc = ingest_document(self.w["admin"], "Hiring Policy", "policy.md", POLICY)

    def test_who_can_join_soon_uses_policy_and_live_data(self):
        def final(messages):
            candidates = last_tool_result(messages)["candidates"]
            self.assertEqual([c["name"] for c in candidates], ["Priya Nair"])  # Rohan has 90 days
            return answer(f"Per policy, soon means 30 days or less [doc:{self.doc.id}:0]. "
                          f"Priya Nair can join in 30 days [{candidates[0]['source_id']}].")

        llm = FakeLLM(call("search_documents", query="join soon notice period"),
                      call("search_candidates", max_notice_days=30), final)
        result = run_agent(self.w["riya"], "Who can join soon?", llm=llm)

        self.assertTrue(result["grounded"])
        self.assertEqual([s["id"] for s in result["sources"]],
                         [f"doc:{self.doc.id}:0", f"candidate:{self.w['priya'].id}"])
        self.assertEqual([t["tool"] for t in result["trace"]], ["search_documents", "search_candidates"])

    def test_answer_without_real_sources_becomes_i_dont_know(self):
        llm = FakeLLM(answer("The salary band for this role is 12-15 LPA [doc:7:3]."))
        result = run_agent(self.w["riya"], "What's the salary band?", llm=llm)
        self.assertEqual(result["answer"], DONT_KNOW)
        self.assertFalse(result["grounded"])

    def test_model_admitting_it_does_not_know_is_kept(self):
        llm = FakeLLM(call("search_documents", query="salary band"),
                      answer("I don't know. The uploaded policy does not mention salary bands."))
        result = run_agent(self.w["riya"], "What's the salary band?", llm=llm)
        self.assertTrue(result["answer"].startswith("I don't know."))
        self.assertEqual(result["sources"], [])

    def test_empty_search_is_citable(self):
        def final(messages):
            result = last_tool_result(messages)
            self.assertEqual(result["count"], 0)
            return answer(f"Nobody in the pipeline has 20+ years [{result['search_source_id']}].")

        llm = FakeLLM(call("search_candidates", min_experience=20), final)
        result = run_agent(self.w["riya"], "Anyone with 20 years?", llm=llm)
        self.assertTrue(result["grounded"])
        self.assertEqual(result["sources"][0]["kind"], "search")

    def test_bad_tool_arguments_are_reported_back_to_the_model(self):
        def final(messages):
            self.assertIn("error", last_tool_result(messages))
            return answer("I don't know; that lookup failed.")

        llm = FakeLLM(call("get_candidate", wrong_arg=1), final)
        run_agent(self.w["riya"], "Tell me about X", llm=llm)


class SafeActionTests(APITestCase):
    def setUp(self):
        self.w = make_world()

    def propose(self, user, **args):
        llm = FakeLLM(call("propose_update", **args), answer("I've proposed it. Nothing changes until you approve."))
        return run_agent(user, "do it", llm=llm)

    def test_proposal_changes_nothing_until_approved(self):
        priya = self.w["priya"]
        result = self.propose(self.w["riya"], candidate_id=priya.id, stage="interview", reason="Passed screening")
        self.assertEqual(len(result["actions"]), 1)
        priya.refresh_from_db()
        self.assertEqual(priya.stage, "screening")  # untouched

        self.client.force_authenticate(self.w["riya"])
        response = self.client.post(f"/api/assistant/actions/{result['actions'][0].id}/approve/")
        self.assertEqual(response.status_code, 200)
        priya.refresh_from_db()
        self.assertEqual(priya.stage, "interview")
        self.assertEqual(Activity.objects.get(candidate=priya).via, Activity.Via.ASSISTANT)

    def test_reject_leaves_candidate_alone(self):
        result = self.propose(self.w["riya"], candidate_id=self.w["priya"].id, stage="offer", reason="x")
        self.client.force_authenticate(self.w["riya"])
        self.client.post(f"/api/assistant/actions/{result['actions'][0].id}/reject/")
        self.w["priya"].refresh_from_db()
        self.assertEqual(self.w["priya"].stage, "screening")
        again = self.client.post(f"/api/assistant/actions/{result['actions'][0].id}/approve/")
        self.assertEqual(again.status_code, 409)  # a decided proposal cannot be approved later

    def test_viewer_cannot_even_propose(self):
        def final(messages):
            self.assertIn("read-only", last_tool_result(messages)["error"])
            return answer("You can't change candidates: your role is read-only.")

        llm = FakeLLM(call("propose_update", candidate_id=self.w["priya"].id, stage="interview", reason="x"), final)
        result = run_agent(self.w["viewer"], "move Priya", llm=llm)
        self.assertEqual(result["actions"], [])
        self.assertEqual(PendingAction.objects.count(), 0)
        self.assertIn("read-only", result["answer"])  # an explained refusal is not replaced by "I don't know"

    def test_recruiter_cannot_propose_on_other_recruiters_job(self):
        llm = FakeLLM(call("propose_update", candidate_id=self.w["rohan"].id, stage="offer", reason="x"),
                      answer("Not allowed: Rohan is not on your job."))
        result = run_agent(self.w["riya"], "move Rohan", llm=llm)
        self.assertEqual(result["actions"], [])

    def test_only_the_requester_can_approve(self):
        result = self.propose(self.w["admin"], candidate_id=self.w["priya"].id, stage="interview", reason="x")
        self.client.force_authenticate(self.w["riya"])
        response = self.client.post(f"/api/assistant/actions/{result['actions'][0].id}/approve/")
        self.assertEqual(response.status_code, 403)
        self.w["priya"].refresh_from_db()
        self.assertEqual(self.w["priya"].stage, "screening")

    def test_permission_rechecked_at_approval(self):
        result = self.propose(self.w["riya"], candidate_id=self.w["priya"].id, stage="interview", reason="x")
        self.w["backend"].recruiter = self.w["kabir"]  # job reassigned before Riya approves
        self.w["backend"].save()
        self.client.force_authenticate(self.w["riya"])
        response = self.client.post(f"/api/assistant/actions/{result['actions'][0].id}/approve/")
        self.assertEqual(response.status_code, 403)
        self.assertEqual(PendingAction.objects.get().status, "failed")
        self.w["priya"].refresh_from_db()
        self.assertEqual(self.w["priya"].stage, "screening")

    def test_stale_proposal_is_refused(self):
        result = self.propose(self.w["riya"], candidate_id=self.w["priya"].id, stage="interview", reason="x")
        self.w["priya"].stage = "offer"  # someone else moved her in the meantime
        self.w["priya"].save()
        self.client.force_authenticate(self.w["riya"])
        response = self.client.post(f"/api/assistant/actions/{result['actions'][0].id}/approve/")
        self.assertEqual(response.status_code, 409)
        self.w["priya"].refresh_from_db()
        self.assertEqual(self.w["priya"].stage, "offer")

    def test_invalid_stage_move_is_refused_at_proposal(self):
        llm = FakeLLM(call("propose_update", candidate_id=self.w["priya"].id, stage="applied", reason="x"),
                      answer("Not allowed: only admins can move candidates back."))
        result = run_agent(self.w["riya"], "move Priya back", llm=llm)
        self.assertEqual(result["actions"], [])


class ChatEndpointTests(APITestCase):
    def setUp(self):
        self.w = make_world()
        self.client.force_authenticate(self.w["riya"])

    def test_missing_api_key_gives_clear_error(self):
        with self.settings(LLM_API_KEY=""):
            response = self.client.post("/api/assistant/chat/", {"message": "hi"}, format="json")
        self.assertEqual(response.status_code, 503)
        self.assertIn("LLM_API_KEY", response.data["detail"])

    def test_chat_returns_actions_as_json(self):
        llm = FakeLLM(call("propose_update", candidate_id=self.w["priya"].id, note="Call back Monday", reason="x"),
                      answer("Proposed a note. Approve it below."))
        with mock.patch("assistant.agent.get_llm", return_value=llm):
            response = self.client.post("/api/assistant/chat/", {"message": "add a note"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["actions"][0]["changes"], {"append_note": "Call back Monday"})
