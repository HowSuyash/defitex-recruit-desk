"""
Cleaning a messy recruiter spreadsheet, on purpose.

Every fix is a small pure function that returns the clean value plus a
human-readable note about what it changed. The import report shows those
notes per row, so a recruiter can see exactly what happened to their data
instead of trusting a black box.

Decisions (also in the README):
- Dates are read day-first (03/04/2026 = 3 April), as Indian spreadsheets write them.
- 10-digit phone numbers are assumed Indian and get +91.
- Notice ranges ("15-30 days") take the upper bound: better to under-promise a joining date.
- Duplicates are matched on email, then phone. Later rows only fill gaps, never overwrite.
- A row with no name, or with neither email nor phone, is skipped and the reason is reported.
"""

import csv
import io
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal

from .models import Stage

# ---------------------------------------------------------------- headers

HEADER_ALIASES = {
    "full_name": ["full name", "name", "candidate", "candidate name", "applicant"],
    "email": ["email", "e-mail", "email id", "mail", "email address"],
    "phone": ["phone", "mobile", "contact", "phone number", "mobile no", "contact no"],
    "job_title": ["job", "position", "role", "applied for", "job title", "opening"],
    "stage": ["stage", "status", "pipeline stage", "current stage"],
    "experience_years": ["experience", "exp", "yrs exp", "years of experience", "total experience", "experience (yrs)"],
    "notice_period": ["notice", "notice period", "np", "availability", "can join in"],
    "location": ["location", "city", "current location"],
    "skills": ["skills", "key skills", "tech stack", "skillset"],
    "source": ["source", "channel", "referred by"],
    "applied_on": ["applied on", "applied", "date", "application date", "date applied"],
    "notes": ["notes", "comments", "remarks"],
    "education": ["education", "qualification", "qualifications", "degree", "highest qualification"],
}
_ALIAS_LOOKUP = {alias: canonical for canonical, aliases in HEADER_ALIASES.items() for alias in aliases}


def normalize_header(header: str) -> str | None:
    key = re.sub(r"[\s_]+", " ", (header or "").strip().lower())
    return _ALIAS_LOOKUP.get(key)


# ---------------------------------------------------------------- field cleaners
# Each returns (value, note). note is "" when nothing needed fixing.

def clean_text(raw: str) -> str:
    return re.sub(r"\s+", " ", (raw or "").replace(" ", " ")).strip()


def clean_name(raw: str) -> tuple[str, str]:
    text = clean_text(raw)
    words = [w.capitalize() if (w.isupper() or w.islower()) and len(w) > 1 else w for w in text.split(" ")]
    name = " ".join(words)
    return name, (f"name '{raw.strip()}' → '{name}'" if name != (raw or "").strip() and name else "")


EMAIL_RE = re.compile(r"^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$")


def clean_email(raw: str) -> tuple[str | None, str]:
    text = clean_text(raw).lower().removeprefix("mailto:").replace(" ", "")
    if not text:
        return None, ""
    if not EMAIL_RE.match(text):
        return None, f"dropped invalid email '{raw.strip()}'"
    return text, ("email normalized" if text != (raw or "").strip() else "")


def clean_phone(raw: str) -> tuple[str, str]:
    text = clean_text(raw)
    if not text:
        return "", ""
    digits = re.sub(r"\D", "", text)
    if len(digits) == 10:
        phone = "+91" + digits
    elif len(digits) == 12 and digits.startswith("91"):
        phone = "+" + digits
    elif len(digits) == 11 and digits.startswith("0"):
        phone = "+91" + digits[1:]
    elif 8 <= len(digits) <= 15 and text.startswith("+"):
        phone = "+" + digits
    else:
        return "", f"dropped unreadable phone '{text}'"
    return phone, (f"phone '{text}' → {phone}" if phone != text else "")


WORD_NUMBERS = {
    "zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
    "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10, "a": 1, "an": 1,
}


def _number(token: str) -> float | None:
    token = token.strip().lower()
    if token in WORD_NUMBERS:
        return float(WORD_NUMBERS[token])
    try:
        return float(token)
    except ValueError:
        return None


def parse_notice_period(raw: str) -> tuple[int | None, str]:
    text = clean_text(raw).lower()
    if not text or text in {"n/a", "na", "-", "?", "unknown", "tbd", "not mentioned"}:
        return None, ""
    if any(w in text for w in ("immediate", "immediately", "serving", "available now", "asap")):
        return 0, f"notice '{raw.strip()}' → 0 days"
    # Ranges like "15-30 days" or "1 to 2 months": keep the upper bound.
    text = re.sub(r"(\d+)\s*(?:-|to|–)\s*(\d+)", r"\2", text)
    match = re.match(r"^([a-z0-9.]+)\s*([a-z]*)", text)
    if not match:
        return None, f"could not read notice period '{raw.strip()}'"
    amount = _number(match.group(1))
    unit = match.group(2)
    if amount is None:
        return None, f"could not read notice period '{raw.strip()}'"
    if unit.startswith(("month", "mon", "mo", "m")) and not unit.startswith("min"):
        days = int(round(amount * 30))
    elif unit.startswith(("week", "wk", "w")):
        days = int(round(amount * 7))
    else:  # "30", "30 days", "30d"
        days = int(round(amount))
    already_days = re.fullmatch(r"\d+\s*(?:d|day|days)?", text) is not None
    note = "" if already_days else f"notice '{raw.strip()}' → {days} days"
    return days, note


def parse_experience(raw: str) -> tuple[Decimal | None, str]:
    text = clean_text(raw).lower()
    if not text or text in {"n/a", "na", "-", "?"}:
        return None, ""
    if text in {"fresher", "fresh", "none", "nil"}:
        return Decimal("0"), f"experience '{raw.strip()}' → 0 years"
    years_match = re.search(r"([a-z0-9.]+)\s*\+?\s*(?:y|yr|yrs|year|years)\b", text)
    months_match = re.search(r"(\d+)\s*(?:m|mo|mos|month|months)\b", text)
    if years_match or months_match:
        years = _number(years_match.group(1)) if years_match else 0.0
        months = float(months_match.group(1)) if months_match else 0.0
        if years is None:
            return None, f"could not read experience '{raw.strip()}'"
        total = years + months / 12
    else:
        total = _number(text.rstrip("+"))
        if total is None:
            return None, f"could not read experience '{raw.strip()}'"
    value = Decimal(str(round(total, 1)))
    if value < 0 or value > 60:
        return None, f"dropped implausible experience '{raw.strip()}'"
    was_plain_number = re.fullmatch(r"\d+(?:\.\d+)?", text) is not None and Decimal(text) == value
    note = "" if was_plain_number else f"experience '{raw.strip()}' → {value} years"
    return value, note


STAGE_SYNONYMS = {
    Stage.APPLIED: ["applied", "new", "sourced", "application", "received", "fresh"],
    Stage.SCREENING: ["screening", "screen", "phone screen", "hr round", "hr screen", "shortlisted", "shortlist"],
    Stage.INTERVIEW: ["interview", "interviewing", "intvw", "technical", "tech round", "l1", "l2", "round 1", "round 2"],
    Stage.OFFER: ["offer", "offered", "offer sent", "offer made"],
    Stage.HIRED: ["hired", "joined", "onboarded", "accepted"],
    Stage.REJECTED: ["rejected", "reject", "declined", "dropped", "not selected", "no", "withdrawn", "on hold - rejected"],
}
_STAGE_LOOKUP = {syn: stage for stage, syns in STAGE_SYNONYMS.items() for syn in syns}


def parse_stage(raw: str) -> tuple[str, str]:
    text = clean_text(raw).lower().rstrip(".")
    if not text:
        return Stage.APPLIED, "no stage given → applied"
    if text in _STAGE_LOOKUP:
        stage = _STAGE_LOOKUP[text]
        return stage, ("" if text == stage else f"stage '{raw.strip()}' → {stage}")
    # Free text like "Interview scheduled" or "Offer declined". Check later stages
    # first, so "offer declined" reads as rejected and "offer accepted" as hired.
    for syn, stage in reversed(list(_STAGE_LOOKUP.items())):
        if syn != "no" and re.search(rf"\b{re.escape(syn)}\b", text):
            return stage, f"stage '{raw.strip()}' → {stage}"
    return Stage.APPLIED, f"unknown stage '{raw.strip()}' → applied"


DATE_FORMATS = ["%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%d/%m/%y", "%d-%m-%y",
                "%d %b %Y", "%d %B %Y", "%b %d %Y", "%B %d %Y", "%d-%b-%Y", "%d-%b-%y", "%Y/%m/%d"]


def parse_date(raw: str) -> tuple[date | None, str]:
    text = clean_text(raw).replace(",", "")
    if not text:
        return None, ""
    for fmt in DATE_FORMATS:
        try:
            parsed = datetime.strptime(text, fmt).date()
        except ValueError:
            continue
        note = "" if text == parsed.isoformat() else f"date '{raw.strip()}' → {parsed.isoformat()}"
        return parsed, note
    return None, f"could not read date '{raw.strip()}'"


def clean_skills(raw: str) -> tuple[str, str]:
    parts = [clean_text(p) for p in re.split(r"[,;/|]", raw or "")]
    seen, kept = set(), []
    for part in parts:
        if part and part.lower() not in seen:
            seen.add(part.lower())
            kept.append(part)
    skills = ", ".join(kept)
    original = clean_text(raw)
    return skills, ("skills tidied" if skills != original and original else "")


# ---------------------------------------------------------------- whole file

@dataclass
class RowResult:
    row: int                      # 1-based line number in the CSV (header = 1)
    status: str                   # "ok" | "fixed" | "merged" | "skipped"
    data: dict = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)
    reason: str = ""


CLEANERS = {
    "full_name": clean_name,
    "email": clean_email,
    "phone": clean_phone,
    "stage": parse_stage,
    "experience_years": parse_experience,
    "notice_period": parse_notice_period,
    "applied_on": parse_date,
    "skills": clean_skills,
}


def clean_row(raw: dict) -> tuple[dict, list[str]]:
    data, notes = {}, []
    for key, value in raw.items():
        cleaner = CLEANERS.get(key)
        if cleaner:
            clean, note = cleaner(value or "")
        else:
            clean, note = clean_text(value or ""), ""
        data[key] = clean
        if note:
            notes.append(note)
    data["notice_period_days"] = data.pop("notice_period", None)
    if "stage" not in data:
        data["stage"] = Stage.APPLIED
    return data, notes


def read_csv(text: str) -> tuple[list[dict], list[str]]:
    """Return rows keyed by canonical field name, plus notes about ignored columns."""
    text = text.lstrip("﻿")  # Excel's UTF-8 BOM
    reader = csv.reader(io.StringIO(text))
    try:
        headers = next(reader)
    except StopIteration:
        return [], ["file is empty"]
    mapped = [normalize_header(h) for h in headers]
    ignored = [h for h, m in zip(headers, mapped) if not m and h.strip()]
    file_notes = [f"ignored unknown column '{h}'" for h in ignored]
    rows = []
    for values in reader:
        row = {}
        for canonical, value in zip(mapped, values):
            if canonical and value.strip() and not row.get(canonical):
                row[canonical] = value
        rows.append(row)
    return rows, file_notes


def _merge(into: dict, extra: dict, row: int) -> list[str]:
    """
    Fill empty fields of `into` from `extra`. Never overwrites a value that is
    already there, but a second email or phone is kept in the notes so no way
    of reaching the candidate is lost.
    """
    filled = []
    for key, value in extra.items():
        if value in (None, ""):
            continue
        if into.get(key) in (None, ""):
            into[key] = value
            filled.append(key.replace("_", " "))
        elif key in ("email", "phone") and value != into[key]:
            extra_line = f"Also listed with {key} {value} (CSV row {row})."
            into["notes"] = f"{into.get('notes') or ''}\n{extra_line}".strip()
            filled.append(f"alternate {key}")
    return filled


def clean_csv(text: str) -> tuple[list[RowResult], list[str]]:
    rows, file_notes = read_csv(text)
    results: list[RowResult] = []
    by_email: dict[str, RowResult] = {}
    by_phone: dict[str, RowResult] = {}

    for index, raw in enumerate(rows, start=2):
        if not any((v or "").strip() for v in raw.values()):
            continue  # blank line: not worth a report entry
        data, notes = clean_row(raw)
        result = RowResult(row=index, status="fixed" if notes else "ok", data=data, notes=notes)

        if not data.get("full_name"):
            result.status, result.reason = "skipped", "no name"
        elif not data.get("email") and not data.get("phone"):
            result.status, result.reason = "skipped", "no valid email or phone, so we can't contact or de-duplicate them"
        else:
            first = by_email.get(data.get("email") or "") or by_phone.get(data.get("phone") or "")
            if first:
                filled = _merge(first.data, data, index)
                result.status = "merged"
                result.reason = f"duplicate of row {first.row}" + (f"; filled {', '.join(filled)}" if filled else "")
            else:
                if data.get("email"):
                    by_email[data["email"]] = result
                if data.get("phone"):
                    by_phone[data["phone"]] = result
        results.append(result)
    return results, file_notes
