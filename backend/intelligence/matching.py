"""
Explainable candidate-job matching.

The score is deterministic arithmetic over evidence, not an LLM's opinion, so
the same data always gives the same score and every point can be traced to a
quote from the candidate's record.

What counts (and its weight):
    required skills 55 · preferred skills 15 · experience 20 · qualifications 10

Rules that keep it fair and honest:
- Only these fields are read: listed skills, resume text, recruiter notes,
  years of experience and education. Name, contact details, location, source,
  notice period and pipeline stage are never part of the score.
- Missing information is not negative evidence. If experience or education is
  unknown, that part is left out of the score (and the coverage figure shows
  how much of the score could be measured). A skill not found in the record
  earns no credit and is reported as "not found in profile", not "lacks".
- Negative evidence is only stated when the record actually shows it, e.g.
  3 years recorded against a 5-year minimum.
- Skills implied by another skill (PostgreSQL → SQL) earn half credit and are
  labelled as implied.
- The score ranks; it never rejects. Decisions stay with a person.
"""

from dataclasses import dataclass
from decimal import Decimal

from recruit.models import Candidate, Stage

from .resume_text import degree_fields, degree_level, education_lines, experience_lines, lines_mentioning, project_lines
from .skills import IMPLIES, find_skills, parse_skill_list, search_skill, snippet

WEIGHTS = {"required_skills": 55, "preferred_skills": 15, "experience": 20, "qualifications": 10}
IMPLIED_CREDIT = 0.5
FIELDS_USED = ["skills", "resume_text", "notes", "experience_years", "education"]
NOT_USED_NOTE = ("Only skills, resume text, recruiter notes, experience and education are used. Name, contact details, "
                 "location, source, notice period and stage never affect the score.")
OPEN_STAGES = [Stage.APPLIED, Stage.SCREENING, Stage.INTERVIEW, Stage.OFFER]

EVIDENCE_FIELDS = [("resume_text", "resume"), ("notes", "recruiter notes")]


@dataclass
class Requirements:
    required: list[str]
    preferred: list[str]
    min_experience: float | None
    qualifications: str

    @property
    def empty(self) -> bool:
        return not (self.required or self.preferred or self.min_experience is not None or self.qualifications)


def job_requirements(job) -> Requirements:
    required = parse_skill_list(job.required_skills)
    required_lower = {s.lower() for s in required}
    preferred = [s for s in parse_skill_list(job.preferred_skills) if s.lower() not in required_lower]
    min_exp = float(job.min_experience_years) if job.min_experience_years is not None else None
    return Requirements(required, preferred, min_exp, (job.qualifications or "").strip())


def _skill_evidence(candidate: Candidate, skill: str, known: dict) -> dict | None:
    """Where the record shows `skill`. Direct evidence first, then implied."""
    listed = {s.lower(): s for s in parse_skill_list(candidate.skills)}
    if skill.lower() in listed:
        return {"kind": "direct", "source": "listed skills", "quote": candidate.skills}
    for field, label in EVIDENCE_FIELDS:
        text = getattr(candidate, field) or ""
        hit = search_skill(skill, text)
        if hit:
            return {"kind": "direct", "source": label, "quote": snippet(text, hit.start, hit.end)}
    for have, evidence in known.items():
        if skill in IMPLIES.get(have, []):
            return {"kind": "implied", "source": evidence["source"], "quote": evidence["quote"], "via": have}
    return None


def _known_skills(candidate: Candidate) -> dict:
    """Every vocabulary skill evidenced anywhere in the record, used for 'implied by' checks."""
    known = {s: {"source": "listed skills", "quote": candidate.skills} for s in parse_skill_list(candidate.skills)}
    for field, label in EVIDENCE_FIELDS:
        text = getattr(candidate, field) or ""
        for hit in find_skills(text):
            known.setdefault(hit.skill, {"source": label, "quote": snippet(text, hit.start, hit.end)})
    return known


def _skills_component(candidate, skills, known):
    matched, missing, credit = [], [], 0.0
    for skill in skills:
        evidence = _skill_evidence(candidate, skill, known)
        if evidence:
            credit += 1 if evidence["kind"] == "direct" else IMPLIED_CREDIT
            matched.append({"skill": skill, **evidence})
        else:
            missing.append(skill)
    return matched, missing, (credit / len(skills) if skills else None)


def _education_text(candidate: Candidate) -> str:
    if candidate.education.strip():
        return candidate.education.strip()
    return " ".join(education_lines(candidate.resume_text))


def analyze(candidate: Candidate, job) -> dict:
    req = job_requirements(job)
    known = _known_skills(candidate)
    components, strengths, gaps = [], [], []

    if req.empty:
        return {
            "candidate_id": candidate.id, "job_id": job.id, "score": None, "coverage": 0,
            "explanation": "This job has no requirements yet, so there is nothing to match against. "
                           "Add required skills, experience or qualifications to the job.",
            "components": [], "matched_skills": [], "missing_skills": [], "strengths": [], "gaps": [],
            "experience": None, "education": None, "relevant_projects": [], "relevant_experience": [],
            "fields_used": FIELDS_USED, "not_used": NOT_USED_NOTE,
        }

    has_skill_data = bool(candidate.skills.strip() or candidate.resume_text.strip() or known)
    if (req.required or req.preferred) and not has_skill_data:
        # No skills, resume or skill mentions at all: absence of data, not absence of skills.
        # Scoring the other parts alone would rank this person on experience only, so don't.
        return {
            "candidate_id": candidate.id, "job_id": job.id, "score": None, "coverage": 0,
            "explanation": "Not scored: the record has no skills, resume or skill mentions, so we can't tell "
                           "whether the requirements are met. Add their skills or upload a resume.",
            "components": [], "matched_skills": [], "missing_skills": [], "strengths": [],
            "gaps": [{"kind": "missing_info", "text": "No skills or resume on record"}],
            "experience": None, "education": None, "relevant_projects": [], "relevant_experience": [],
            "fields_used": FIELDS_USED, "not_used": NOT_USED_NOTE,
        }

    # Skills
    req_matched, req_missing, req_score = _skills_component(candidate, req.required, known)
    pref_matched, pref_missing, pref_score = _skills_component(candidate, req.preferred, known)
    for m in req_matched:
        m["required"] = True
    for m in pref_matched:
        m["required"] = False
    if req.required:
        components.append({"name": "Required skills", "weight": WEIGHTS["required_skills"], "score": req_score,
                           "status": "measured",
                           "detail": f"{len(req_matched)} of {len(req.required)} evidenced"})
    if req.preferred:
        components.append({"name": "Preferred skills", "weight": WEIGHTS["preferred_skills"], "score": pref_score,
                           "status": "measured",
                           "detail": f"{len(pref_matched)} of {len(req.preferred)} evidenced"})
    direct_required = [m["skill"] for m in req_matched if m["kind"] == "direct"]
    if direct_required:
        strengths.append(f"Has {len(direct_required)} of {len(req.required)} required skills: {', '.join(direct_required)}")
    for m in req_matched + pref_matched:
        if m["kind"] == "implied":
            strengths.append(f"{m['skill']} is implied by {m['via']} (half credit)")
    if pref_matched:
        strengths.append(f"Preferred skills: {', '.join(m['skill'] for m in pref_matched)}")
    for skill in req_missing:
        gaps.append({"kind": "missing_info", "text": f"Required skill {skill} not found in the profile"})
    for skill in pref_missing:
        gaps.append({"kind": "missing_info", "text": f"Preferred skill {skill} not found in the profile"})

    # Experience
    experience = None
    if req.min_experience is not None:
        years = float(candidate.experience_years) if candidate.experience_years is not None else None
        if years is None:
            components.append({"name": "Experience", "weight": WEIGHTS["experience"], "score": None,
                               "status": "unknown", "detail": "Experience not recorded"})
            gaps.append({"kind": "missing_info", "text": f"Experience not recorded (job asks for {req.min_experience:g}+ years)"})
        else:
            score = 1.0 if years >= req.min_experience else (years / req.min_experience if req.min_experience else 1.0)
            components.append({"name": "Experience", "weight": WEIGHTS["experience"], "score": score,
                               "status": "measured",
                               "detail": f"{years:g} years against {req.min_experience:g}+ required"})
            if years >= req.min_experience:
                strengths.append(f"{years:g} years of experience meets the {req.min_experience:g}-year minimum")
            else:
                gaps.append({"kind": "negative_evidence",
                             "text": f"{years:g} years of experience recorded; the job asks for {req.min_experience:g}+"})
        experience = {"years": years, "required": req.min_experience}

    # Qualifications
    education = None
    if req.qualifications:
        cand_text = _education_text(candidate)
        job_level, cand_level = degree_level(req.qualifications), degree_level(cand_text)
        job_fields, cand_fields = degree_fields(req.qualifications), degree_fields(cand_text)
        education = {"required": req.qualifications, "candidate": cand_text or None}
        if cand_level is None:
            components.append({"name": "Qualifications", "weight": WEIGHTS["qualifications"], "score": None,
                               "status": "unknown", "detail": "Education not recorded"})
            gaps.append({"kind": "missing_info", "text": f"Education not recorded (job asks for: {req.qualifications})"})
        else:
            level_ok = job_level is None or cand_level >= job_level
            field_ok = not job_fields or not cand_fields or bool(job_fields & cand_fields)
            score = 1.0 if (level_ok and field_ok) else 0.5 if level_ok else 0.0
            components.append({"name": "Qualifications", "weight": WEIGHTS["qualifications"], "score": score,
                               "status": "measured", "detail": cand_text[:120]})
            if score == 1.0:
                strengths.append(f"Education fits: {cand_text[:100]}")
            elif not level_ok:
                gaps.append({"kind": "negative_evidence", "text": f"Recorded education ({cand_text[:80]}) is below: {req.qualifications}"})
            else:
                gaps.append({"kind": "negative_evidence", "text": f"Degree is in a different field than: {req.qualifications}"})

    # Projects and experience lines that mention the job's skills
    job_skills = set(req.required) | set(req.preferred)
    relevant_projects = lines_mentioning(project_lines(candidate.resume_text), job_skills)
    relevant_experience = lines_mentioning(experience_lines(candidate.resume_text), job_skills)
    if relevant_projects:
        strengths.append(f"{len(relevant_projects)} resume project(s) use the job's skills")

    # Score: weighted average over the parts that could be measured.
    measured = [c for c in components if c["score"] is not None]
    total_weight = sum(c["weight"] for c in components)
    measured_weight = sum(c["weight"] for c in measured)
    score = round(100 * sum(c["score"] * c["weight"] for c in measured) / measured_weight) if measured_weight else None
    coverage = round(100 * measured_weight / total_weight) if total_weight else 0

    has_profile = bool(candidate.skills.strip() or candidate.resume_text.strip())
    explanation = _explain(score, coverage, components, has_profile)

    return {
        "candidate_id": candidate.id,
        "job_id": job.id,
        "score": score,
        "coverage": coverage,
        "explanation": explanation,
        "components": components,
        "matched_skills": req_matched + pref_matched,
        "missing_skills": [{"skill": s, "required": True} for s in req_missing]
                          + [{"skill": s, "required": False} for s in pref_missing],
        "strengths": strengths,
        "gaps": gaps,
        "experience": experience,
        "education": education,
        "relevant_projects": relevant_projects,
        "relevant_experience": relevant_experience,
        "fields_used": FIELDS_USED,
        "not_used": NOT_USED_NOTE,
    }


def _explain(score, coverage, components, has_profile) -> str:
    if score is None:
        return "Not enough information in the record to score this candidate for this job."
    parts = [f"{c['name']}: {c['detail']}" for c in components if c["status"] == "measured"]
    unknown = [c["name"].lower() for c in components if c["status"] == "unknown"]
    text = f"{score}% match. " + "; ".join(parts) + "."
    if unknown:
        text += f" Not scored because the record doesn't say: {', '.join(unknown)} ({coverage}% of the score could be measured)."
    if not has_profile:
        text += " The record has no skills or resume, so skill matches could not be checked."
    return text


def _summary(candidate: Candidate, analysis: dict) -> dict:
    required = [m for m in analysis["matched_skills"] if m.get("required")]
    return {
        "candidate_id": candidate.id,
        "name": candidate.full_name,
        "job": candidate.job.title if candidate.job else None,
        "job_id": candidate.job_id,
        "stage": candidate.stage,
        "experience_years": float(candidate.experience_years) if candidate.experience_years is not None else None,
        # Shown for planning only; never part of the score.
        "notice_period_days": candidate.notice_period_days,
        "score": analysis["score"],
        "coverage": analysis["coverage"],
        "required_matched": len(required),
        "matched_skills": [m["skill"] for m in analysis["matched_skills"]],
        "missing_skills": [m["skill"] for m in analysis["missing_skills"]],
        "strengths": analysis["strengths"][:3],
        "gaps": analysis["gaps"][:3],
        "explanation": analysis["explanation"],
    }


def rank_candidates(job, pool: str = "applicants", include_closed: bool = False, limit: int | None = None) -> list[dict]:
    """
    Rank candidates for `job`. pool="applicants" ranks people on this job;
    pool="all" ranks everyone in the pipeline (to find people who applied elsewhere).
    Unscorable candidates are listed last, never dropped.
    """
    qs = Candidate.objects.select_related("job")
    if pool == "applicants":
        qs = qs.filter(job=job)
    if not include_closed:
        qs = qs.filter(stage__in=OPEN_STAGES)
    rows = [_summary(c, analyze(c, job)) for c in qs]
    rows.sort(key=lambda r: (r["score"] is None, -(r["score"] or 0), -r["required_matched"], r["name"]))
    for i, row in enumerate(rows, start=1):
        row["rank"] = i
    return rows[:limit] if limit else rows


def compare_candidates(job, candidates: list[Candidate]) -> dict:
    """Side-by-side view: one row per requirement, one column per candidate."""
    req = job_requirements(job)
    analyses = {c.id: analyze(c, job) for c in candidates}
    rows = []
    for skill, required in [(s, True) for s in req.required] + [(s, False) for s in req.preferred]:
        cells = {}
        for c in candidates:
            hit = next((m for m in analyses[c.id]["matched_skills"] if m["skill"] == skill), None)
            cells[c.id] = ({"status": hit["kind"], "source": hit["source"], "via": hit.get("via")}
                           if hit else {"status": "not_found"})
        rows.append({"requirement": skill, "required": required, "cells": cells})
    return {
        "job_id": job.id,
        "candidates": [_summary(c, analyses[c.id]) for c in candidates],
        "rows": rows,
        "experience": {c.id: analyses[c.id]["experience"] for c in candidates},
        "education": {c.id: analyses[c.id]["education"] for c in candidates},
    }


def suggest_jobs(candidate: Candidate, jobs, limit: int = 3) -> list[dict]:
    """Best-fitting open jobs for a candidate (used for resumes and profiles)."""
    out = []
    for job in jobs:
        analysis = analyze(candidate, job)
        if analysis["score"] is not None:
            out.append({"job_id": job.id, "title": job.title, "score": analysis["score"],
                        "coverage": analysis["coverage"], "explanation": analysis["explanation"],
                        "matched_skills": [m["skill"] for m in analysis["matched_skills"]]})
    out.sort(key=lambda r: -r["score"])
    return out[:limit]


def as_decimal(value) -> Decimal | None:
    return None if value in (None, "") else Decimal(str(value))
