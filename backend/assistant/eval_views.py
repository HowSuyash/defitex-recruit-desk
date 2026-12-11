"""API for the AI Evaluation Lab. Anyone signed in can read results; only admins start runs."""

from django.db.models import Count
from rest_framework.decorators import api_view
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response

from recruit.models import Role
from recruit.permissions import role_of

from . import evals
from .llm import llm_configured
from .models import EvalRun
from .serializers import EvalRunDetailSerializer, EvalRunSerializer


@api_view(["GET"])
def eval_cases(request):
    return Response({
        "llm_configured": llm_configured(),
        "categories": evals.CATEGORIES,
        "cases": [{"id": c.id, "suite": c.suite, "category": c.category, "title": c.title,
                   "question": c.question, "expected": c.expected} for c in evals.CASES],
    })


@api_view(["GET"])
def eval_runs(request):
    return Response(EvalRunSerializer(
        EvalRun.objects.select_related("started_by").annotate(done_count=Count("results"))
        .order_by("-started_at", "-id")[:30], many=True).data)


@api_view(["GET"])
def eval_run_detail(request, pk):
    run = get_object_or_404(EvalRun.objects.prefetch_related("results"), pk=pk)
    return Response(EvalRunDetailSerializer(run).data)


@api_view(["POST"])
def eval_run_start(request):
    if role_of(request.user) != Role.ADMIN:
        raise PermissionDenied("Only admins can run evaluations.")
    suite = request.data.get("suite", "guardrail")
    if suite not in ("guardrail", "live", "all"):
        raise ValidationError({"suite": "Use guardrail, live or all."})
    case_ids = request.data.get("cases") or None
    if case_ids is not None and (not isinstance(case_ids, list) or not all(isinstance(c, str) for c in case_ids)):
        raise ValidationError({"cases": "Give a list of case ids."})
    run = evals.run_suite(suite, user=request.user, case_ids=case_ids)
    return Response(EvalRunDetailSerializer(run).data, status=201)
