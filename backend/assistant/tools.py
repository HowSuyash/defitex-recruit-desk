"""
The tools the assistant can call. Read tools fetch live data; the one write
tool, `propose_update`, only creates a PendingAction for the user to approve.

Every record a tool returns carries a `source_id`. The agent may only cite ids
that a tool actually returned in this turn (see agent.py), which is how answers
stay tied to real data.
"""

import json
from dataclasses import dataclass, field

from django.db.models import Count
from rest_framework.exceptions import APIException

from recruit.models import Candidate, Job, Stage
from recruit.permissions import can_edit_candidate, ensure_can_edit_candidate
from recruit.services import check_stage_transition
from recruit.views import filter_candidates

from .models import PendingAction
from .retrieval import search_chunks

OPEN_STAGES = [Stage.APPLIED, Stage.SCREENING, Stage.INTERVIEW, Stage.OFFER]

TOOL_SPECS = [
    {
        "type": "function",
        "function": {
            "name": "search_candidates",
            "description": (
                "Search candidates in the live database. All filters are optional and combine with AND. "
                "By default only candidates still in the pipeline (not hired or rejected) are returned."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "text": {"type": "string", "description": "Matches name, email, skills, location or job title."},
                    "stage": {"type": "string", "enum": Stage.values},
                    "job_id": {"type": "integer"},
                    "max_notice_days": {"type": "integer", "description": "Notice period at most this many days. 0 = immediate joiners."},
                    "min_experience": {"type": "number", "description": "Minimum years of experience."},
                    "include_closed": {"type": "boolean", "description": "Also include hired and rejected candidates."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_candidate",
            "description": "Full details for one candidate, including notes and recent activity.",
            "parameters": {
                "type": "object",
                "properties": {"candidate_id": {"type": "integer"}},
                "required": ["candidate_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "list_jobs",
            "description": "All jobs with their owner recruiter and how many candidates are in each stage.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_documents",
            "description": (
                "Search uploaded policy documents (hiring policy, notice period rules, referral bonus, etc.). "
                "Returns the most relevant passages."
            ),
            "parameters": {
                "type": "object",
                "properties": {"query": {"type": "string"}},
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "propose_update",
            "description": (
                "Propose a change to ONE candidate. This does NOT change anything: it creates a proposal "
                "that the user must approve in the app. Use it only when the user asks for a change. "
                "Fields you may change: stage, notice_period_days, and adding a note."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "candidate_id": {"type": "integer"},
                    "stage": {"type": "string", "enum": Stage.values},
                    "notice_period_days": {"type": "integer", "minimum": 0, "maximum": 365},
                    "note": {"type": "string", "description": "A note to append to the candidate's notes."},
                    "reason": {"type": "string", "description": "One short sentence: why, in the user's words."},
                },
                "required": ["candidate_id", "reason"],
            },
        },
    },
]


@dataclass
class ToolContext:
    user: object
    sources: dict = field(default_factory=dict)     # source_id -> source dict shown to the user
    actions: list = field(default_factory=list)     # PendingActions created this turn
    search_count: int = 0

    def add_source(self, source_id: str, kind: str, label: str, detail: str = "", **extra) -> str:
        self.sources[source_id] = {"id": source_id, "kind": kind, "label": label, "detail": detail, **extra}
        return source_id


def _candidate_summary(ctx: ToolContext, c: Candidate) -> dict:
    sid = ctx.add_source(
        f"candidate:{c.id}", "candidate", c.full_name,
        f"{c.job.title if c.job else 'No job'} · {Stage(c.stage).label} · notice "
        f"{'unknown' if c.notice_period_days is None else str(c.notice_period_days) + ' days'}",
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
    ctx.search_count += 1
    search_id = ctx.add_source(f"search:{ctx.search_count}", "search", "Candidate search",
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
        "applied_on": c.applied_on.isoformat() if c.applied_on else None,
        "notes": c.notes,
        "you_can_edit": can_edit_candidate(ctx.user, c),
        "recent_activity": [f"{a.created_at:%Y-%m-%d} {a.summary}" for a in c.activities.all()[:5]],
    })
    return data


def list_jobs(ctx: ToolContext):
    jobs = []
    for job in Job.objects.select_related("recruiter"):
        counts = dict(job.candidates.values_list("stage").annotate(n=Count("id")))
        sid = ctx.add_source(f"job:{job.id}", "job", job.title,
                             f"{job.get_status_display()} · owner {job.recruiter.username if job.recruiter else 'none'}",
                             job_id=job.id)
        jobs.append({
            "source_id": sid, "id": job.id, "title": job.title, "department": job.department,
            "location": job.location, "status": job.status,
            "recruiter": job.recruiter.username if job.recruiter else None,
            "candidates_by_stage": {s: counts.get(s, 0) for s in Stage.values},
        })
    return {"jobs": jobs}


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
                         "text": chunk.text, "relevance": score})
    if not passages:
        return {"passages": [], "note": "No uploaded document mentions this."}
    return {"passages": passages}


EDITABLE = ("stage", "notice_period_days")


def propose_update(ctx: ToolContext, candidate_id, reason="", stage=None, notice_period_days=None, note=None):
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
        candidate=c, requested_by=ctx.user, changes=changes, previous=previous, reason=reason[:500]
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
    "list_jobs": list_jobs,
    "search_documents": search_documents,
    "propose_update": propose_update,
}


def run_tool(ctx: ToolContext, name: str, arguments: str | dict) -> dict:
    """Execute one tool call from the model. Bad input becomes an error the model can read and recover from."""
    fn = TOOLS.get(name)
    if fn is None:
        return {"error": f"Unknown tool '{name}'."}
    try:
        args = json.loads(arguments or "{}") if isinstance(arguments, str) else dict(arguments or {})
        args = {k: v for k, v in args.items() if v is not None}
        return fn(ctx, **args)
    except (TypeError, ValueError, json.JSONDecodeError) as exc:
        return {"error": f"Bad arguments for {name}: {exc}"}
