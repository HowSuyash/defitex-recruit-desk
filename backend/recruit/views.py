from django.contrib.auth import authenticate
from django.db.models import Count, Q
from rest_framework import status, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .importer import run_import
from .insights import pipeline_summary, stuck_candidates
from .models import Activity, Candidate, Job, Stage
from .permissions import IsAdminOrRecruiterOrReadOnly, can_add_candidate_to_job, ensure_can_edit_candidate, is_admin
from .serializers import (ActivityFeedSerializer, CandidateDetailSerializer, CandidateSerializer,
                          CandidateWriteSerializer, JobSerializer, UserSerializer)
from .services import update_candidate


@api_view(["POST"])
@permission_classes([AllowAny])
def login(request):
    user = authenticate(username=request.data.get("username"), password=request.data.get("password"))
    if not user:
        return Response({"detail": "Wrong username or password."}, status=status.HTTP_400_BAD_REQUEST)
    token, _ = Token.objects.get_or_create(user=user)
    return Response({"token": token.key, "user": UserSerializer(user).data})


@api_view(["GET"])
def me(request):
    return Response(UserSerializer(request.user).data)


@api_view(["GET"])
def users(request):
    """Everyone in the app with their role, for picking a job's recruiter."""
    from django.contrib.auth import get_user_model

    people = get_user_model().objects.filter(is_active=True).order_by("username")
    return Response(UserSerializer(people, many=True).data)


@api_view(["GET"])
def stats(request):
    """Pipeline counts per stage, optionally for one job."""
    qs = Candidate.objects.all()
    if request.query_params.get("job"):
        qs = qs.filter(job_id=request.query_params["job"])
    counts = dict(qs.values_list("stage").annotate(n=Count("id")))
    return Response({"total": qs.count(), "by_stage": {s: counts.get(s, 0) for s in Stage.values}})


@api_view(["GET"])
def dashboard(request):
    """Everything the dashboard shows, computed from live data."""
    from assistant.models import PendingAction

    summary = pipeline_summary()
    return Response({
        **summary,
        "stuck": stuck_candidates(),
        "pending_approvals": PendingAction.objects.filter(
            requested_by=request.user, status=PendingAction.Status.PENDING).count(),
        "recent_activity": ActivityFeedSerializer(
            Activity.objects.select_related("actor", "candidate")[:8], many=True).data,
    })


@api_view(["GET"])
def activity_feed(request):
    """The audit log across all candidates. Filters: via, actor (username), candidate."""
    qs = Activity.objects.select_related("actor", "candidate")
    params = request.query_params
    if params.get("via"):
        qs = qs.filter(via=params["via"])
    if params.get("actor"):
        qs = qs.filter(actor__username=params["actor"])
    if params.get("candidate"):
        qs = qs.filter(candidate_id=params["candidate"])
    return Response(ActivityFeedSerializer(qs[:200], many=True).data)


# What a recruiter may change on a job they own. Owner and status stay admin-only.
RECRUITER_JOB_FIELDS = {"description", "required_skills", "preferred_skills", "min_experience_years", "qualifications"}


class JobViewSet(viewsets.ModelViewSet):
    serializer_class = JobSerializer
    permission_classes = [IsAdminOrRecruiterOrReadOnly]

    def get_queryset(self):
        return Job.objects.select_related("recruiter").annotate(candidate_count=Count("candidates"))

    def create(self, request, *args, **kwargs):
        if not is_admin(request.user):
            raise PermissionDenied("Only admins can create jobs.")
        return super().create(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        if not is_admin(request.user):
            raise PermissionDenied("Only admins can delete jobs.")
        return super().destroy(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        if not is_admin(request.user):
            job = self.get_object()
            if job.recruiter_id != request.user.id:
                raise PermissionDenied("You can only edit jobs you own.")
            extra = set(request.data) - RECRUITER_JOB_FIELDS
            if extra:
                raise PermissionDenied(f"Recruiters can only edit the description and requirements, not: {', '.join(sorted(extra))}.")
        kwargs["partial"] = True
        return super().update(request, *args, **kwargs)


def filter_candidates(qs, params):
    """Shared by the list endpoint and the assistant's search tool."""
    if params.get("job"):
        qs = qs.filter(job_id=params["job"])
    if params.get("stage"):
        qs = qs.filter(stage__in=str(params["stage"]).split(","))
    if params.get("q"):
        q = params["q"]
        qs = qs.filter(Q(full_name__icontains=q) | Q(email__icontains=q) | Q(skills__icontains=q)
                       | Q(location__icontains=q) | Q(job__title__icontains=q))
    if params.get("max_notice_days") not in (None, ""):
        qs = qs.filter(notice_period_days__isnull=False, notice_period_days__lte=int(params["max_notice_days"]))
    if params.get("min_experience") not in (None, ""):
        qs = qs.filter(experience_years__gte=params["min_experience"])
    return qs


class CandidateViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdminOrRecruiterOrReadOnly]

    def get_queryset(self):
        qs = Candidate.objects.select_related("job")
        if self.action == "retrieve":
            qs = qs.prefetch_related("activities__actor")
        try:
            return filter_candidates(qs, self.request.query_params)
        except ValueError:
            raise ValidationError("max_notice_days must be a number.")

    def get_serializer_class(self):
        if self.action == "retrieve":
            return CandidateDetailSerializer
        if self.action in ("create", "update", "partial_update"):
            return CandidateWriteSerializer
        return CandidateSerializer

    def perform_create(self, serializer):
        if not can_add_candidate_to_job(self.request.user, serializer.validated_data.get("job")):
            raise PermissionDenied("Recruiters can only add candidates to jobs they own.")
        serializer.save()

    def update(self, request, *args, **kwargs):
        candidate = self.get_object()
        serializer = self.get_serializer(candidate, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        update_candidate(request.user, candidate, dict(serializer.validated_data))
        return Response(CandidateDetailSerializer(candidate, context={"request": request}).data)

    def destroy(self, request, *args, **kwargs):
        if not is_admin(request.user):
            raise PermissionDenied("Only admins can delete candidates.")
        return super().destroy(request, *args, **kwargs)

    @action(detail=True, methods=["post"])
    def move(self, request, pk=None):
        """Move a candidate to another hiring stage: {"stage": "interview"}."""
        candidate = self.get_object()
        ensure_can_edit_candidate(request.user, candidate)
        update_candidate(request.user, candidate, {"stage": request.data.get("stage")})
        return Response(CandidateSerializer(candidate, context={"request": request}).data)


@api_view(["POST"])
def import_candidates(request):
    """Upload a CSV. commit=false (default) previews the cleaning; commit=true saves."""
    if not is_admin(request.user):
        raise PermissionDenied("Only admins can import candidates.")
    upload = request.FILES.get("file")
    if not upload:
        raise ValidationError({"file": "Attach a CSV file."})
    raw = upload.read()
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        text = raw.decode("cp1252", errors="replace")  # Excel on Windows
    commit = str(request.data.get("commit", "false")).lower() in ("1", "true", "yes")
    return Response(run_import(request.user, text, commit))
