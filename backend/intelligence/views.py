from rest_framework.decorators import api_view
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response

from assistant.llm import LLMError, get_llm, llm_configured
from assistant.retrieval import UnsupportedFile, extract_text
from recruit.models import Candidate, Job, Role
from recruit.permissions import role_of

from .matching import analyze, compare_candidates, rank_candidates, suggest_jobs
from .requirements import analyze_job_description
from .resume import parse_resume

MAX_COMPARE = 5


def _get(model, pk, label):
    try:
        return model.objects.select_related(*(["job"] if model is Candidate else [])).get(pk=int(pk))
    except (TypeError, ValueError):
        raise ValidationError({label: "Must be a number."})
    except model.DoesNotExist:
        raise NotFound(f"No {label} with id {pk}.")


@api_view(["GET"])
def ranking(request, job_id):
    """Candidates ranked for a job. ?pool=applicants (default) or all; ?include_closed=1."""
    job = _get(Job, job_id, "job")
    pool = request.query_params.get("pool", "applicants")
    if pool not in ("applicants", "all"):
        raise ValidationError({"pool": "Use 'applicants' or 'all'."})
    include_closed = request.query_params.get("include_closed") in ("1", "true")
    return Response({"job_id": job.id, "pool": pool, "ranking": rank_candidates(job, pool, include_closed)})


@api_view(["GET"])
def match(request):
    """Full explained analysis of one candidate against one job."""
    job = _get(Job, request.query_params.get("job"), "job")
    candidate = _get(Candidate, request.query_params.get("candidate"), "candidate")
    return Response(analyze(candidate, job))


@api_view(["GET"])
def compare(request):
    """?job=1&candidates=4,7,9 (2 to 5 candidates)."""
    job = _get(Job, request.query_params.get("job"), "job")
    try:
        ids = [int(x) for x in request.query_params.get("candidates", "").split(",") if x.strip()]
    except ValueError:
        raise ValidationError({"candidates": "Give candidate ids separated by commas."})
    if not 2 <= len(set(ids)) <= MAX_COMPARE:
        raise ValidationError({"candidates": f"Pick between 2 and {MAX_COMPARE} candidates."})
    found = {c.id: c for c in Candidate.objects.select_related("job").filter(id__in=ids)}
    missing = [i for i in ids if i not in found]
    if missing:
        raise NotFound(f"No candidate with id {', '.join(map(str, missing))}.")
    return Response(compare_candidates(job, [found[i] for i in dict.fromkeys(ids)]))


@api_view(["GET"])
def suggested_jobs(request, candidate_id):
    candidate = _get(Candidate, candidate_id, "candidate")
    jobs = Job.objects.filter(status=Job.Status.OPEN)
    return Response({"candidate_id": candidate.id, "suggestions": suggest_jobs(candidate, jobs, limit=5)})


@api_view(["POST"])
def analyze_job(request):
    """
    Suggest structured requirements from a job description. Saves nothing:
    the person reviews the suggestion and saves the job themselves.
    """
    if role_of(request.user) not in (Role.ADMIN, Role.RECRUITER):
        raise PermissionDenied("Only admins and recruiters can analyse job descriptions.")
    text = str(request.data.get("description", "")).strip()
    if not text:
        raise ValidationError({"description": "Paste a job description."})
    if len(text) > 20000:
        raise ValidationError({"description": "Keep it under 20,000 characters."})
    use_llm = str(request.data.get("use_llm", "")).lower() in ("1", "true") and llm_configured()
    try:
        result = analyze_job_description(text, llm=get_llm() if use_llm else None)
    except LLMError as exc:
        result = analyze_job_description(text)
        result["warning"] = f"The LLM pass failed, so these are rule-based suggestions only. ({exc})"
    result["llm_available"] = llm_configured()
    return Response(result)


MAX_RESUME_BYTES = 5 * 1024 * 1024


@api_view(["POST"])
def parse_resume_view(request):
    """
    Read a resume (PDF, DOCX or text) into a draft candidate for review. Saves
    nothing: the recruiter checks the draft and saves it through the normal
    candidate form, where the usual permission checks apply.
    """
    if role_of(request.user) not in (Role.ADMIN, Role.RECRUITER):
        raise PermissionDenied("Only admins and recruiters can add candidates.")
    upload = request.FILES.get("file")
    if upload:
        if upload.size > MAX_RESUME_BYTES:
            raise ValidationError({"file": "Keep resumes under 5 MB."})
        try:
            text = extract_text(upload.name, upload.read())
        except UnsupportedFile as exc:
            raise ValidationError({"file": str(exc)})
        filename = upload.name
    else:
        text = str(request.data.get("text", ""))
        filename = None
    if not text.strip():
        raise ValidationError({"file": "Attach a .pdf, .docx or .txt resume, or paste its text."})
    text = text[:50000]
    use_llm = str(request.data.get("use_llm", "")).lower() in ("1", "true") and llm_configured()
    result = parse_resume(text, llm=get_llm() if use_llm else None)
    result["filename"] = filename
    result["llm_available"] = llm_configured()
    return Response(result)
