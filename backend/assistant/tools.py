"""
The tools the assistant can call. Read tools fetch live data through the same
code the app's pages use; the one write tool, `propose_update`, only creates a
PendingAction for the user to approve. The model never touches the database
directly, and every argument it sends is validated before a tool runs.

Every record a tool returns carries a `source_id`. The agent may only cite ids
that a tool actually returned in this turn (see agent.py), which is how answers
stay tied to real data.
"""

import json
import logging
import re
from dataclasses import dataclass, field

from django.db.models import Count, Q
from rest_framework.exceptions import APIException

from intelligence.matching import analyze, compare_candidates, rank_candidates
from recruit.insights import pipeline_summary, recruitment_summary, stuck_candidates
from recruit.models import Candidate, Job, Role, Stage
from recruit.permissions import can_edit_candidate, ensure_can_edit_candidate, role_of
from recruit.services import check_stage_transition
from recruit.views import filter_candidates

from .models import PendingAction
from .retrieval import search_chunks
from .safety import UNTRUSTED_NOTE, untrusted
from .validation import validate_arguments

logger = logging.getLogger(__name__)

OPEN_STAGES = [Stage.APPLIED, Stage.SCREENING, Stage.INTERVIEW, Stage.OFFER]
MAX_PROPOSALS_PER_TURN = 10
# Tools a plan step can name (everything but the planner itself).
PLANNABLE_TOOLS = [
    "search_jobs", "get_job", "search_candidates", "get_candidate", "search_documents", "rank_candidates_for_job",
    "analyze_candidate_match", "compare_candidates", "pipeline_summary", "find_stuck_candidates",
    "recruitment_summary", "propose_update",
]
# Who may call what. Checked in run_tool before any tool runs, from the logged-in
# user's role, never from anything the model says.
WRITE_TOOLS = {"propose_update"}


def _spec(name, description, properties=None, required=None):
    return {"type": "function", "function": {
        "name": name, "description": description,
        "parameters": {"type": "object", "properties": properties or {}, "required": required or []},
    }}


TOOL_SPECS = [
    _spec("search_candidates",
          "Search candidates in the live database. All filters are optional and combine with AND. "
          "By default only candidates still in the pipeline (not hired or rejected) are returned.",
          {
              "text": {"type": "string", "maxLength": 200,
                       "description": "Matches name, email, skills, location or job title."},
              "stage": {"type": "string", "enum": Stage.values},
              "job_id": {"type": "integer", "minimum": 1},
              "max_notice_days": {"type": "integer", "minimum": 0, "maximum": 365,
                                  "description": "Notice period at most this many days. 0 = immediate joiners."},
              "min_experience": {"type": "number", "minimum": 0, "maximum": 60,
                                 "description": "Minimum years of experience."},
              "include_closed": {"type": "boolean", "description": "Also include hired and rejected candidates."},
          }),
    _spec("get_candidate", "Full details for one candidate, including notes, resume excerpt and recent activity.",
          {"candidate_id": {"type": "integer", "minimum": 1}}, ["candidate_id"]),
    _spec("search_jobs",
          "Find jobs (and their ids). All filters are optional; with none, every job is returned. Each job has its "
          "owner recruiter, skill requirements and how many candidates are in each stage.",
          {
              "text": {"type": "string", "maxLength": 200, "description": "Matches title, department or location."},
              "status": {"type": "string", "enum": Job.Status.values},
          }),
    _spec("get_job",
          "One job's full requirements: description excerpt, required and preferred skills, minimum experience, "
          "qualifications, owner, and candidates per stage.",
          {"job_id": {"type": "integer", "minimum": 1}}, ["job_id"]),
    _spec("recruitment_summary",
          "Recruitment report for the last `days` days, for all jobs or one job: totals and active candidates, "
          "candidates per stage, candidates added, stage moves in the period, and how many are stuck.",
          {"days": {"type": "integer", "minimum": 1, "maximum": 365, "description": "Default 30."},
           "job_id": {"type": "integer", "minimum": 1}}),
    _spec("plan_workflow",
          "For a request that needs two or more tools, call this FIRST with the steps you will take, in order. "
          "The plan is shown to the user and each step is ticked off as the matching tool runs. It does not run "
          "anything itself.",
          {"steps": {"type": "array", "minItems": 2, "maxItems": 8, "items": {
              "type": "object",
              "properties": {
                  "title": {"type": "string", "minLength": 1, "maxLength": 120,
                            "description": "What this step does, for the user, e.g. 'Rank Python Developer applicants'."},
                  "tool": {"type": "string", "enum": PLANNABLE_TOOLS},
              },
              "required": ["title", "tool"],
          }}}, ["steps"]),
    _spec("search_documents",
          "Search uploaded policy documents (hiring policy, notice period rules, referral bonus, etc.). "
          "Returns the most relevant passages.",
          {"query": {"type": "string", "maxLength": 300}}, ["query"]),
    _spec("rank_candidates_for_job",
          "Rank candidates for a job by the app's explainable match score (skills, experience, education). "
          "pool='applicants' ranks people who applied to this job; pool='all' ranks everyone in the pipeline. "
          "Use the scores as given; do not compute your own.",
          {
              "job_id": {"type": "integer", "minimum": 1},
              "pool": {"type": "string", "enum": ["applicants", "all"]},
              "limit": {"type": "integer", "minimum": 1, "maximum": 15},
          }, ["job_id"]),
    _spec("analyze_candidate_match",
          "Detailed match of one candidate against one job: matched skills with quoted evidence, skills not "
          "found in the profile, experience, education, strengths and gaps.",
          {"candidate_id": {"type": "integer", "minimum": 1}, "job_id": {"type": "integer", "minimum": 1}},
          ["candidate_id", "job_id"]),
    _spec("compare_candidates",
          "Compare 2 to 5 candidates side by side against one job's requirements.",
          {
              "job_id": {"type": "integer", "minimum": 1},
              "candidate_ids": {"type": "array", "items": {"type": "integer", "minimum": 1},
                                "minItems": 2, "maxItems": 5},
          }, ["job_id", "candidate_ids"]),
    _spec("pipeline_summary",
          "Recruitment overview: candidates per stage, and per job the active, interviewing and hired counts, "
          "with flags such as jobs that have too few candidates.",
          {"min_active": {"type": "integer", "minimum": 1, "maximum": 50,
                          "description": "Flag open jobs with fewer active candidates than this. Default 3."}}),
    _spec("find_stuck_candidates",
          "Open candidates whose stage hasn't changed for at least `days` days, longest-waiting first.",
          {"days": {"type": "integer", "minimum": 1, "maximum": 365},
           "stage": {"type": "string", "enum": [s.value for s in OPEN_STAGES]}}),
    _spec("propose_update",
          "Propose a change to ONE candidate. This does NOT change anything: it creates a proposal that the user "
          "must approve in the app. Use it only when the user asks for a change. Call it once per candidate. "
          "Fields you may change: stage, notice_period_days, and adding a note.",
          {
              "candidate_id": {"type": "integer", "minimum": 1},
              "stage": {"type": "string", "enum": Stage.values},
              "notice_period_days": {"type": "integer", "minimum": 0, "maximum": 365},
              "note": {"type": "string", "maxLength": 1000,
                       "description": "A note to append to the candidate's notes."},
              "reason": {"type": "string", "maxLength": 500,
                         "description": "One short sentence: why, in the user's words."},
          }, ["candidate_id", "reason"]),
]
SPECS_BY_NAME = {s["function"]["name"]: s["function"]["parameters"] for s in TOOL_SPECS}


@dataclass
class ToolContext:
    user: object
    workflow: object = None                         # the Workflow these calls belong to, if any
    sources: dict = field(default_factory=dict)     # source_id -> source dict shown to the user
    actions: list = field(default_factory=list)     # PendingActions created this turn
    counters: dict = field(default_factory=dict)
    plan: list = field(default_factory=list)        # steps declared with plan_workflow

    def add_source(self, source_id: str, kind: str, label: str, detail: str = "", **extra) -> str:
        self.sources[source_id] = {"id": source_id, "kind": kind, "label": label, "detail": detail, **extra}
        return source_id

    def next_id(self, kind: str) -> int:
        self.counters[kind] = self.counters.get(kind, 0) + 1
        return self.counters[kind]


def _notice(days):
    return "unknown" if days is None else f"{days} days"


def _candidate_summary(ctx: ToolContext, c: Candidate) -> dict:
    sid = ctx.add_source(
        f"candidate:{c.id}", "candidate", c.full_name,
        f"{c.job.title if c.job else 'No job'} · {Stage(c.stage).label} · notice {_notice(c.notice_period_days)}",
        candidate_id=c.id,
    )
    return {
        "source_id": sid,
        "id": c.id,
        "name": c.full_name,
        "job": c.job.title if c.job else None,
        "job_id": c.job_id,
        "stage": c.stage,
        "notice_period_days": c.notice_period_days,
        "experience_years": float(c.experience_years) if c.experience_years is not None else None,
        "location": c.location,
        "skills": c.skills,
    }


def _job(job_id) -> Job | None:
    return Job.objects.select_related("recruiter").filter(pk=job_id).first()


def _job_source(ctx: ToolContext, job: Job) -> str:
    return ctx.add_source(f"job:{job.id}", "job", job.title,
                          f"{job.get_status_display()} · owner {job.recruiter.username if job.recruiter else 'none'}",
                          job_id=job.id)


# ------------------------------------------------------------------ read tools

def search_candidates(ctx: ToolContext, text=None, stage=None, job_id=None, max_notice_days=None,
                      min_experience=None, include_closed=False):
    qs = Candidate.objects.select_related("job")
    if not include_closed and not stage:
        qs = qs.filter(stage__in=OPEN_STAGES)
    qs = filter_candidates(qs, {
        "q": text, "stage": stage, "job": job_id,
        "max_notice_days": max_notice_days, "min_experience": min_experience,
    }).order_by("notice_period_days", "full_name")
    results = [_candidate_summary(ctx, c) for c in qs[:25]]
    count = qs.count()

    # The search itself is a source, so "nobody matches" is a citable, checkable answer.
    filters = [f"{k} = {v}" for k, v in {
        "text": text, "stage": stage, "job id": job_id, "max notice days": max_notice_days,
        "min experience": min_experience,
    }.items() if v not in (None, "")]
    if not include_closed and not stage:
        filters.append("open stages only")
    search_id = ctx.add_source(f"search:{ctx.next_id('search')}", "search", "Candidate search",
                               f"{'; '.join(filters) or 'no filters'} → {count} match(es)")
    return {"search_source_id": search_id, "count": count, "shown": len(results), "candidates": results}


def get_candidate(ctx: ToolContext, candidate_id):
    c = Candidate.objects.select_related("job").filter(pk=candidate_id).first()
    if not c:
        return {"error": f"No candidate with id {candidate_id}."}
    data = _candidate_summary(ctx, c)
    data.update({
        "email": c.email,
        "phone": c.phone,
        "source": c.source,
        "education": c.education,
        "applied_on": c.applied_on.isoformat() if c.applied_on else None,
        "notes": untrusted(c.notes) if c.notes else None,
        "resume_excerpt": untrusted(c.resume_text[:1500]) if c.resume_text else None,
        "you_can_edit": can_edit_candidate(ctx.user, c),
        "recent_activity": [f"{a.created_at:%Y-%m-%d} {a.summary}" for a in c.activities.all()[:5]],
    })
    return data


def _stage_counts(job: Job) -> dict:
    counts = dict(job.candidates.values_list("stage").annotate(n=Count("id")))
    return {s: counts.get(s, 0) for s in Stage.values}


def _min_exp(job: Job):
    return float(job.min_experience_years) if job.min_experience_years is not None else None


def search_jobs(ctx: ToolContext, text=None, status=None):
    qs = Job.objects.select_related("recruiter")
    if text:
        qs = qs.filter(Q(title__icontains=text) | Q(department__icontains=text) | Q(location__icontains=text))
    if status:
        qs = qs.filter(status=status)
    jobs = [{
        "source_id": _job_source(ctx, job), "id": job.id, "title": job.title, "department": job.department,
        "location": job.location, "status": job.status,
        "recruiter": job.recruiter.username if job.recruiter else None,
        "required_skills": job.required_skills, "preferred_skills": job.preferred_skills,
        "min_experience_years": _min_exp(job), "candidates_by_stage": _stage_counts(job),
    } for job in qs]
    if not jobs:
        sid = ctx.add_source(f"search:{ctx.next_id('search')}", "search", "Job search",
                             f"text = {text or '-'}; status = {status or 'any'} → 0 jobs")
        return {"jobs": [], "search_source_id": sid, "note": "No job matches. Try search_jobs with no filters."}
    return {"jobs": jobs}


def get_job(ctx: ToolContext, job_id):
    job = _job(job_id)
    if not job:
        return {"error": f"No job with id {job_id}. Call search_jobs to find the right id."}
    return {
        "source_id": _job_source(ctx, job), "id": job.id, "title": job.title, "department": job.department,
        "location": job.location, "status": job.status,
        "recruiter": job.recruiter.username if job.recruiter else None,
        "required_skills": job.required_skills, "preferred_skills": job.preferred_skills,
        "min_experience_years": _min_exp(job), "qualifications": job.qualifications,
        # Written by people, so treated like any other untrusted text the model reads.
        "description_excerpt": untrusted(job.description[:1500]) if job.description else None,
        "candidates_by_stage": _stage_counts(job),
        "you_can_edit_its_candidates": role_of(ctx.user) == Role.ADMIN or job.recruiter_id == ctx.user.id,
    }


def recruitment_summary_tool(ctx: ToolContext, days=30, job_id=None):
    job = None
    if job_id is not None:
        job = _job(job_id)
        if not job:
            return {"error": f"No job with id {job_id}."}
    summary = recruitment_summary(days, job_id)
    scope = job.title if job else "all jobs"
    summary["scope"] = scope
    summary["source_id"] = ctx.add_source(
        f"summary:{ctx.next_id('summary')}", "summary", f"Recruitment summary · {scope} · last {days} days",
        f"{summary['active']} active of {summary['total']}; {summary['added_in_period']} added; "
        f"{summary['changes_in_period']} changes; {summary['stuck_count']} stuck",
        job_id=job_id)
    return summary


def plan_workflow(ctx: ToolContext, steps):
    ctx.plan = [{"title": s["title"].strip(), "tool": s["tool"], "status": "pending"} for s in steps]
    return {"ok": True, "steps": len(ctx.plan),
            "message": "Plan recorded and shown to the user. Now run the steps in order."}


def search_documents(ctx: ToolContext, query):
    hits = search_chunks(query, k=3)
    passages = []
    for chunk, score in hits:
        sid = ctx.add_source(
            f"doc:{chunk.document_id}:{chunk.index}", "document",
            f"{chunk.document.title}" + (f" › {chunk.heading}" if chunk.heading else ""),
            chunk.text[:400], document_id=chunk.document_id,
        )
        passages.append({"source_id": sid, "document": chunk.document.title, "section": chunk.heading,
                         **untrusted(chunk.text), "relevance": score})
    if not passages:
        return {"passages": [], "note": "No uploaded document mentions this."}
    return {"passages": passages, "note": UNTRUSTED_NOTE}


def _match_source(ctx: ToolContext, job: Job, row: dict) -> str:
    # The explanation already starts with the score ("72% match. …") or says why there is none.
    return ctx.add_source(f"match:{job.id}:{row['candidate_id']}", "match",
                          f"{row.get('name', 'Candidate')} ↔ {job.title}", row["explanation"],
                          candidate_id=row["candidate_id"], job_id=job.id)


def rank_candidates_for_job(ctx: ToolContext, job_id, pool="applicants", limit=5):
    job = _job(job_id)
    if not job:
        return {"error": f"No job with id {job_id}. Call search_jobs to find the right id."}
    _job_source(ctx, job)
    rows = rank_candidates(job, pool=pool)
    total = len(rows)
    shown = rows[:limit]
    for row in shown:
        row["match_source_id"] = _match_source(ctx, job, row)
        row["candidate_source_id"] = ctx.add_source(
            f"candidate:{row['candidate_id']}", "candidate", row["name"],
            f"{row['job'] or 'No job'} · {Stage(row['stage']).label} · notice {_notice(row['notice_period_days'])}",
            candidate_id=row["candidate_id"])
    ranking_id = ctx.add_source(f"ranking:{job.id}", "ranking", f"Ranking for {job.title}",
                                f"{total} open candidate(s) ranked from {'all jobs' if pool == 'all' else 'applicants'}"
                                f"; top {len(shown)} shown")
    return {
        "ranking_source_id": ranking_id,
        "job": {"id": job.id, "title": job.title, "required_skills": job.required_skills,
                "preferred_skills": job.preferred_skills},
        "pool": pool, "ranked": total, "candidates": shown,
        "how_scores_work": "Computed by the app from evidence in each record. Unknown data is left out, not "
                           "counted against the candidate. 'Missing' means not found in the profile.",
    }


def analyze_candidate_match(ctx: ToolContext, candidate_id, job_id):
    c = Candidate.objects.select_related("job").filter(pk=candidate_id).first()
    if not c:
        return {"error": f"No candidate with id {candidate_id}."}
    job = _job(job_id)
    if not job:
        return {"error": f"No job with id {job_id}."}
    analysis = analyze(c, job)
    _candidate_summary(ctx, c)
    _job_source(ctx, job)
    analysis["match_source_id"] = _match_source(ctx, job, {**analysis, "name": c.full_name})
    analysis["evidence_note"] = UNTRUSTED_NOTE
    return analysis


def compare_candidates_tool(ctx: ToolContext, job_id, candidate_ids):
    job = _job(job_id)
    if not job:
        return {"error": f"No job with id {job_id}."}
    ids = list(dict.fromkeys(candidate_ids))
    found = {c.id: c for c in Candidate.objects.select_related("job").filter(id__in=ids)}
    missing = [i for i in ids if i not in found]
    if missing:
        return {"error": f"No candidate with id {', '.join(map(str, missing))}."}
    if len(ids) < 2:
        return {"error": "Give at least two different candidates."}
    result = compare_candidates(job, [found[i] for i in ids])
    for row in result["candidates"]:
        _candidate_summary(ctx, found[row["candidate_id"]])
        row["match_source_id"] = _match_source(ctx, job, row)
    result["compare_source_id"] = ctx.add_source(
        f"compare:{ctx.next_id('compare')}", "compare", f"Comparison for {job.title}",
        ", ".join(f"{r['name']} {r['score'] if r['score'] is not None else '–'}%" for r in result["candidates"]))
    result["cells_legend"] = "direct = evidenced in the record; implied = implied by a related skill; not_found = not in the profile"
    return result


def pipeline_summary_tool(ctx: ToolContext, min_active=3):
    summary = pipeline_summary(min_active)
    detail = ", ".join(f"{k} {v}" for k, v in summary["by_stage"].items())
    summary["source_id"] = ctx.add_source(f"pipeline:{ctx.next_id('pipeline')}", "pipeline", "Pipeline summary",
                                          f"{summary['total']} candidates: {detail}")
    for job in summary["jobs"]:
        job["source_id"] = ctx.add_source(f"job:{job['job_id']}", "job", job["title"],
                                          f"{job['active']} active · {job['interviewing']} at interview/offer"
                                          + (f" · {'; '.join(job['flags'])}" if job["flags"] else ""),
                                          job_id=job["job_id"])
    return summary


def find_stuck_candidates(ctx: ToolContext, days=14, stage=None):
    rows = stuck_candidates(days, stage)
    for row in rows[:25]:
        row["source_id"] = ctx.add_source(
            f"candidate:{row['candidate_id']}", "candidate", row["name"],
            f"{row['job'] or 'No job'} · {Stage(row['stage']).label} for {row['days_in_stage']} days",
            candidate_id=row["candidate_id"])
    sid = ctx.add_source(f"stuck:{ctx.next_id('stuck')}", "search", "Stuck-candidate check",
                         f"no stage change for {days}+ days{f' in {stage}' if stage else ''} → {len(rows)} found")
    return {"search_source_id": sid, "days": days, "count": len(rows), "candidates": rows[:25]}


# ------------------------------------------------------------------ the one write tool

EDITABLE = ("stage", "notice_period_days")
# Models sometimes put citation ids in the reason ("... [match:107:373]"). The reason is shown to a person
# on the approval card, where a raw id means nothing, so they are removed.
INLINE_CITATION_RE = re.compile(r"\s*\[(?:candidate|job|doc|search|match|ranking|pipeline|stuck|compare|summary):\d+(?::\d+)?\]")


def propose_update(ctx: ToolContext, candidate_id, reason="", stage=None, notice_period_days=None, note=None):
    if len(ctx.actions) >= MAX_PROPOSALS_PER_TURN:
        return {"error": f"At most {MAX_PROPOSALS_PER_TURN} proposals per request. Ask the user to approve these first."}
    c = Candidate.objects.select_related("job").filter(pk=candidate_id).first()
    if not c:
        return {"error": f"No candidate with id {candidate_id}."}
    changes = {}
    if stage is not None and stage != c.stage:
        changes["stage"] = stage
    if notice_period_days is not None and notice_period_days != c.notice_period_days:
        changes["notice_period_days"] = int(notice_period_days)
    if note and note.strip():
        changes["append_note"] = note.strip()[:1000]
    if not changes:
        return {"error": "That would not change anything: the candidate already has those values."}
    duplicate = PendingAction.objects.filter(candidate=c, requested_by=ctx.user, changes=changes,
                                             status=PendingAction.Status.PENDING).first()
    if duplicate:
        return {"error": f"The same change for {c.full_name} is already waiting for approval "
                         f"(proposal #{duplicate.id}). Don't propose it again; point the user to that card."}

    # Check now so the user is not asked to approve something that would fail.
    # The same checks run again at approval time (see actions.py).
    try:
        ensure_can_edit_candidate(ctx.user, c)
        if "stage" in changes:
            check_stage_transition(ctx.user, c.stage, changes["stage"])
    except APIException as exc:
        detail = exc.detail
        if isinstance(detail, dict):
            detail = " ".join(str(v[0] if isinstance(v, list) else v) for v in detail.values())
        return {"error": f"Not allowed: {detail}"}

    previous = {f: getattr(c, f) for f in EDITABLE if f in changes}
    action = PendingAction.objects.create(
        candidate=c, requested_by=ctx.user, changes=changes, previous=previous, reason=INLINE_CITATION_RE.sub("", reason or "").strip()[:500],
        workflow=ctx.workflow,
    )
    ctx.actions.append(action)
    summary = _candidate_summary(ctx, c)
    return {
        "proposal_id": action.id,
        "status": "waiting_for_user_approval",
        "candidate": summary,
        "message": "Nothing has changed yet. Tell the user to review and approve the proposal card below.",
    }


TOOLS = {
    "search_candidates": search_candidates,
    "get_candidate": get_candidate,
    "search_jobs": search_jobs,
    "get_job": get_job,
    "search_documents": search_documents,
    "rank_candidates_for_job": rank_candidates_for_job,
    "analyze_candidate_match": analyze_candidate_match,
    "compare_candidates": compare_candidates_tool,
    "pipeline_summary": pipeline_summary_tool,
    "find_stuck_candidates": find_stuck_candidates,
    "recruitment_summary": recruitment_summary_tool,
    "plan_workflow": plan_workflow,
    "propose_update": propose_update,
}
assert set(TOOLS) == set(SPECS_BY_NAME), "every tool needs a spec and every spec a tool"


def run_tool(ctx: ToolContext, name: str, arguments: str | dict) -> dict:
    """
    Execute one tool call from the model. Arguments are parsed and validated
    against the tool's schema first; any problem becomes an error the model can
    read and fix, and the tool does not run.
    """
    fn = TOOLS.get(name)
    if fn is None:
        return {"error": f"Unknown tool '{name}'. Available: {', '.join(TOOLS)}."}
    try:
        args = json.loads(arguments or "{}") if isinstance(arguments, str) else dict(arguments or {})
    except json.JSONDecodeError as exc:
        return {"error": f"Arguments for {name} are not valid JSON: {exc}"}
    if not isinstance(args, dict):
        return {"error": f"Arguments for {name} must be a JSON object."}
    args = {k: v for k, v in args.items() if v is not None}
    problems = validate_arguments(SPECS_BY_NAME[name], args)
    if problems:
        return {"error": f"Invalid arguments for {name}: {'; '.join(problems)}."}

    role = role_of(ctx.user)
    if not role:
        return {"error": "Not allowed: you need to be signed in."}
    if name in WRITE_TOOLS and role not in (Role.ADMIN, Role.RECRUITER):
        return {"error": "Not allowed: your role is read-only, so you cannot propose changes."}
    try:
        return fn(ctx, **args)
    except Exception:  # a bug or a database problem must not crash the whole request
        logger.exception("Tool %s failed", name)
        return {"error": f"The {name} tool failed unexpectedly. Nothing was changed. Tell the user it failed."}
