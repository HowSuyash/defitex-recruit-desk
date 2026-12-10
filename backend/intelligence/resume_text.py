"""Reading structure out of resume text: sections, project lines, experience lines and degrees."""

import re

from .skills import find_skills
from .textutil import split_sections

PROJECT_SECTIONS = {"projects", "personal projects", "academic projects"}
EXPERIENCE_SECTIONS = {"experience", "work experience", "professional experience", "employment",
                       "employment history", "internships", "internship"}
EDUCATION_SECTIONS = {"education", "academics", "qualifications"}

DEGREE_LEVELS = [
    # (level, patterns). Higher level number = higher degree.
    (3, r"ph\.?\s?d|doctorate"),
    (2, r"m\.?\s?tech|m\.?\s?e\b|master'?s?|m\.?\s?sc|mca|mba|post[- ]?graduate|pgdm"),
    (1, r"b\.?\s?tech|b\.?\s?e\b|bachelor'?s?|b\.?\s?sc|bca|b\.?\s?com|bba|undergraduate|graduate|graduation"),
    (0, r"diploma|12th|hsc|higher secondary"),
]
FIELD_WORDS = {
    "computer science": ["computer science", "cse", "computer engineering", "information technology", "b.tech it", "software"],
    "data science": ["data science", "statistics", "mathematics", "analytics"],
    # Subjects only: a degree name such as B.Tech or B.E. says nothing about the field.
    "engineering": ["engineering"],
    "mechanical": ["mechanical"],
    "electronics": ["electronics", "electrical", "ece", "eee"],
    "civil": ["civil"],
    "human resources": ["human resources", "hr", "personnel management"],
    "business": ["business", "commerce", "management", "mba", "marketing", "finance"],
}


def section_lines(text: str, names: set[str]) -> list[str]:
    return [line for heading, lines in split_sections(text) if heading in names for line in lines]


def project_lines(text: str) -> list[str]:
    return section_lines(text, PROJECT_SECTIONS)


def experience_lines(text: str) -> list[str]:
    return section_lines(text, EXPERIENCE_SECTIONS)


def education_lines(text: str) -> list[str]:
    lines = section_lines(text, EDUCATION_SECTIONS)
    if lines:
        return lines
    # No education heading: fall back to any line that names a degree.
    return [line for _, ls in split_sections(text) for line in ls if degree_level(line) is not None][:3]


def degree_level(text: str) -> int | None:
    """Highest degree level mentioned in `text`, or None if no degree is mentioned."""
    lowered = (text or "").lower()
    for level, pattern in DEGREE_LEVELS:
        if re.search(rf"(?<![a-z]){pattern}", lowered):
            return level
    return None


ENGINEERING_DEGREE_RE = re.compile(r"(?<![a-z])(b\.?\s?tech|b\.?\s?e\b|m\.?\s?tech|m\.?\s?e\b)")
ENGINEERING_BRANCHES = {"mechanical", "electronics", "civil"}  # not CS: a B.Sc CS is not an engineering degree


def degree_fields(text: str, holder: bool = False) -> set[str]:
    """
    Fields of study named in `text`. With holder=True (a candidate's own
    education), an engineering degree or branch also counts as "engineering",
    so a job asking for "any engineering degree" accepts it. Not for job text:
    there "B.Tech/B.E. in Computer Science" must not accept every engineer.
    """
    lowered = f" {(text or '').lower()} "
    fields = {field for field, words in FIELD_WORDS.items()
              if any(re.search(rf"(?<![a-z]){re.escape(w)}(?![a-z])", lowered) for w in words)}
    if holder and (fields & ENGINEERING_BRANCHES or ENGINEERING_DEGREE_RE.search(lowered)):
        fields.add("engineering")
    return fields


def lines_mentioning(lines: list[str], skills: set[str], limit: int = 4) -> list[dict]:
    """Lines that mention any of `skills`, with which skills they mention."""
    out = []
    for line in lines:
        found = [h.skill for h in find_skills(line) if h.skill in skills]
        if found:
            out.append({"text": line, "skills": found})
        if len(out) >= limit:
            break
    return out
