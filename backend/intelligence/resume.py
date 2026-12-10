"""
Reading a resume into a draft candidate record, for a recruiter to review.

Nothing here saves anything. Every extracted value carries the line it came
from, so the recruiter can check it. Values an LLM suggests are kept only if
they can be found in the resume text; the rest are reported as dropped.
"""

import re
from datetime import date

from assistant.safety import find_injection
from recruit.cleaning import clean_email, clean_name, clean_phone, parse_notice_period
from recruit.models import Candidate, Job

from .matching import suggest_jobs
from .requirements import EXPERIENCE_RE
from .resume_text import education_lines, experience_lines, project_lines
from .skills import find_skills, search_skill, snippet
from .textutil import contains_phrase, is_heading, normalize_space

EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
PHONE_RE = re.compile(r"(?<!\d)(?:\+?91[\s-]?)?(?:\(?0?\d{2,5}\)?[\s-]?)?\d{3,5}[\s-]?\d{4,6}(?!\d)")
LABEL_RE = re.compile(r"^\s*(location|address|city|based in|current location)\s*[:\-]\s*(.+)$", re.I)
NOTICE_RE = re.compile(r"(notice period[^.\n]*|immediate(?:ly)? (?:joiner|available)|serving notice[^.\n]*)", re.I)
MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], start=1)}
DATE = r"(?:(?P<{p}m>[A-Za-z]{{3,9}})\.?\s+|(?P<{p}n>\d{{1,2}})[/.-])?(?P<{p}y>(?:19|20)\d{{2}})"
RANGE_RE = re.compile(DATE.format(p="a") + r"\s*(?:-|–|—|to)\s*(?:" + DATE.format(p="b") +
                      r"|(?P<now>present|current|now|till date|ongoing))", re.I)
NAME_RE = re.compile(r"^[A-Za-z][A-Za-z.'\- ]{1,60}$")


def _field(value, evidence=None, source="rule", **extra):
    return {"value": value, "evidence": evidence, "source": source, **extra}


def _line_with(text: str, needle: str) -> str:
    for line in text.splitlines():
        if needle and needle.lower() in line.lower():
            return normalize_space(line)[:200]
    return ""


def _name(text: str):
    for raw in text.splitlines()[:6]:
        line = raw.strip().lstrip("#").strip()
        if not line or is_heading(line) or "@" in line or any(ch.isdigit() for ch in line):
            continue
        words = line.split()
        if 2 <= len(words) <= 4 and NAME_RE.match(line) and line.lower() not in ("curriculum vitae", "resume"):
            name, _ = clean_name(line)
            return _field(name, line)
        break  # the name is expected at the very top; anything else is a guess we don't make
    return _field(None)


def _email(text: str):
    match = EMAIL_RE.search(text)
    if not match:
        return _field(None)
    email, _ = clean_email(match.group(0))
    return _field(email, _line_with(text, match.group(0)))


def _phone(text: str):
    for match in PHONE_RE.finditer(text):
        digits = re.sub(r"\D", "", match.group(0))
        if 10 <= len(digits) <= 13:
            phone, _ = clean_phone(match.group(0))
            if phone:
                return _field(phone, _line_with(text, match.group(0).strip()))
    return _field(None)


def _location(text: str):
    for line in text.splitlines():
        match = LABEL_RE.match(line)
        if match:
            return _field(normalize_space(match.group(2))[:100], normalize_space(line))
    return _field(None)


def _notice(text: str):
    match = NOTICE_RE.search(text)
    if not match:
        return _field(None)
    phrase = match.group(0)
    if re.search(r"immediate", phrase, re.I):
        return _field(0, _line_with(text, phrase))
    if re.search(r"serving notice", phrase, re.I):
        days, _ = parse_notice_period(phrase.split("notice", 1)[-1])
        return _field(days, _line_with(text, phrase), note="Currently serving notice")
    after = re.split(r"notice period\s*[:\-]?\s*(?:of|is)?\s*", phrase, flags=re.I)[-1]
    days, _ = parse_notice_period(after)
    return _field(days, _line_with(text, phrase)) if days is not None else _field(None)


def _month(name, number):
    if number:
        return max(1, min(12, int(number)))
    if name:
        return MONTHS.get(name[:3].lower(), 1)
    return 1


def experience_from_dates(lines: list[str], today: date | None = None) -> tuple[float | None, list[str]]:
    """Total years covered by date ranges in work-experience lines, with overlaps merged."""
    today = today or date.today()
    spans, evidence = [], []
    for line in lines:
        for m in RANGE_RE.finditer(line):
            start = (int(m.group("ay")), _month(m.group("am"), m.group("an")))
            if m.group("now"):
                end = (today.year, today.month)
            else:
                end = (int(m.group("by")), _month(m.group("bm"), m.group("bn")))
            a, b = start[0] * 12 + start[1], end[0] * 12 + end[1]
            if a <= b <= today.year * 12 + today.month:
                spans.append((a, b))
                evidence.append(normalize_space(line)[:200])
    if not spans:
        return None, []
    spans.sort()
    total, (cur_a, cur_b) = 0, spans[0]
    for a, b in spans[1:]:
        if a <= cur_b:
            cur_b = max(cur_b, b)
        else:
            total += cur_b - cur_a
            cur_a, cur_b = a, b
    total += cur_b - cur_a
    return round(total / 12, 1), list(dict.fromkeys(evidence))


def _experience(text: str):
    # 1. An explicit statement such as "4+ years of experience".
    for line in text.splitlines()[:40]:
        if "experience" in line.lower():
            match = EXPERIENCE_RE.search(line)
            if match:
                return _field(float(match.group(1)), normalize_space(line)[:200], method="stated")
    # 2. Otherwise add up the date ranges in the experience section.
    years, evidence = experience_from_dates(experience_lines(text))
    if years is not None:
        return _field(years, "; ".join(evidence[:3]), method="from dates",
                      note="Estimated from the date ranges listed under experience. Please check.")
    return _field(None)


def _skills(text: str):
    hits = find_skills(text)
    items = [{"skill": h.skill, "quote": snippet(text, h.start, h.end, 40)} for h in hits]
    return _field(", ".join(h.skill for h in hits) or None, None, items=items)


def _education(text: str):
    lines = education_lines(text)
    if not lines:
        return _field(None)
    value = "; ".join(lines[:3])[:300]
    return _field(value, lines[0][:200])


RULE_FIELDS = {
    "full_name": _name, "email": _email, "phone": _phone, "location": _location,
    "experience_years": _experience, "notice_period_days": _notice, "skills": _skills, "education": _education,
}

LLM_PROMPT = """Extract candidate details from the resume the user sends.
Copy values exactly as written in the resume. If something is not in the resume, use null; never guess.
Return JSON with keys: full_name, email, phone, location, experience_years (number, only if the resume states it),
notice_period (text as written), skills (list of skill names as written), education (text as written)."""


def merge_llm(text: str, fields: dict, suggestion: dict) -> list[dict]:
    """Fill gaps from an LLM suggestion, keeping only values found in the text. Returns what was dropped."""
    dropped = []
    if not isinstance(suggestion, dict):
        return [{"field": "*", "value": str(suggestion)[:100], "why": "not a JSON object"}]

    def take(key, value, check, convert=lambda v: v):
        if value in (None, "", []):
            return
        if fields[key]["value"] not in (None, ""):
            return  # rules found it already; the rules' value has evidence
        if check(value):
            fields[key] = _field(convert(value), _line_with(text, str(value)) or None, source="llm")
        else:
            dropped.append({"field": key, "value": str(value)[:100], "why": "not found in the resume"})

    for key in ("full_name", "location", "education"):
        take(key, suggestion.get(key), lambda v: isinstance(v, str) and contains_phrase(text, v))
    take("email", suggestion.get("email"), lambda v: isinstance(v, str) and v.lower() in text.lower(),
         lambda v: clean_email(v)[0])
    take("phone", suggestion.get("phone"),
         lambda v: isinstance(v, str) and re.sub(r"\D", "", v)[-10:] in re.sub(r"\D", "", text),
         lambda v: clean_phone(v)[0] or v)
    years = suggestion.get("experience_years")
    take("experience_years", years,
         lambda v: isinstance(v, (int, float)) and any(float(m.group(1)) == float(v) for m in EXPERIENCE_RE.finditer(text)),
         float)
    notice = suggestion.get("notice_period")
    take("notice_period_days", notice,
         lambda v: isinstance(v, str) and contains_phrase(text, v) and parse_notice_period(v)[0] is not None,
         lambda v: parse_notice_period(v)[0])

    skills = suggestion.get("skills") or []
    if isinstance(skills, list):
        known = {i["skill"] for i in fields["skills"].get("items", [])}
        for name in skills[:40]:
            if not isinstance(name, str) or not name.strip():
                continue
            hit = search_skill(name, text)
            if hit is None:
                dropped.append({"field": "skills", "value": name[:100], "why": "not found in the resume"})
            elif hit.skill not in known:
                known.add(hit.skill)
                fields["skills"]["items"].append({"skill": hit.skill, "quote": snippet(text, hit.start, hit.end, 40),
                                                  "source": "llm"})
        fields["skills"]["value"] = ", ".join(i["skill"] for i in fields["skills"]["items"]) or None
    return dropped


def find_duplicates(email=None, phone=None, full_name=None, exclude_id=None) -> list[dict]:
    """Existing candidates that may be the same person, strongest reasons first."""
    found: dict[int, dict] = {}

    def add(c, reason, strong):
        row = found.setdefault(c.id, {"candidate_id": c.id, "name": c.full_name, "email": c.email,
                                      "job": c.job.title if c.job else None, "stage": c.stage,
                                      "reasons": [], "strength": "possible"})
        row["reasons"].append(reason)
        if strong:
            row["strength"] = "strong"

    qs = Candidate.objects.select_related("job")
    if exclude_id:
        qs = qs.exclude(pk=exclude_id)
    if email:
        for c in qs.filter(email__iexact=email):
            add(c, "same email", True)
    digits = re.sub(r"\D", "", phone or "")[-10:]
    if len(digits) == 10:
        for c in qs.filter(phone__endswith=digits):
            add(c, "same phone number", True)
    if full_name:
        key = re.sub(r"[^a-z]", "", full_name.lower())
        for c in qs.filter(full_name__iexact=full_name.strip()) | qs.filter(full_name__icontains=full_name.split()[-1]):
            if re.sub(r"[^a-z]", "", c.full_name.lower()) == key:
                add(c, "same name", False)
    return sorted(found.values(), key=lambda r: (r["strength"] != "strong", r["name"]))


def parse_resume(text: str, llm=None) -> dict:
    """A draft candidate from resume text, with evidence for every value. Saves nothing."""
    text = (text or "").replace("\r\n", "\n").strip()
    fields = {key: fn(text) for key, fn in RULE_FIELDS.items()}
    warnings, dropped, llm_used = [], [], False

    if llm is not None:
        from assistant.llm import LLMError

        try:
            suggestion = llm.complete_json(LLM_PROMPT, text[:12000])
            dropped = merge_llm(text, fields, suggestion or {})
            llm_used = True
        except LLMError as exc:
            warnings.append(f"The language model could not be used ({exc}); showing rule-based extraction only.")

    flagged = find_injection(text)
    if flagged:
        warnings.append(f"This resume contains instruction-like text ('{flagged}'). It is stored as data only; "
                        "the assistant is told not to follow it.")
    if len(text) < 200:
        warnings.append("Very little text was found. If this is a scanned PDF, the text may not be extractable.")

    values = {k: f["value"] for k, f in fields.items()}
    draft = Candidate(full_name=values["full_name"] or "", skills=values["skills"] or "",
                      experience_years=values["experience_years"], education=values["education"] or "",
                      resume_text=text)
    return {
        "fields": fields,
        "not_found": [k for k, f in fields.items() if f["value"] in (None, "")],
        "projects": project_lines(text)[:8],
        "experience_lines": experience_lines(text)[:12],
        "duplicates": find_duplicates(values["email"], values["phone"], values["full_name"]),
        "suggested_jobs": suggest_jobs(draft, Job.objects.filter(status=Job.Status.OPEN), limit=3),
        "warnings": warnings,
        "llm_used": llm_used,
        "dropped": dropped,
        "text": text,
    }
