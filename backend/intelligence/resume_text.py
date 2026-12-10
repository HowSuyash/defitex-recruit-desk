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
    "engineering": ["engineering", "b.tech", "btech", "b.e", "m.tech"],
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


def degree_fields(text: str) -> set[str]:
    lowered = f" {(text or '').lower()} "
    return {field for field, words in FIELD_WORDS.items()
            if any(re.search(rf"(?<![a-z]){re.escape(w)}(?![a-z])", lowered) for w in words)}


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
