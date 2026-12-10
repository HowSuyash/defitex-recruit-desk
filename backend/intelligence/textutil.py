"""Small text helpers shared by job-description and resume analysis."""

import re

HEADING_WORDS = {
    "summary", "profile", "objective", "about", "about me", "experience", "work experience", "professional experience",
    "employment", "employment history", "internships", "internship", "projects", "personal projects",
    "academic projects", "education", "academics", "qualifications", "skills", "technical skills", "key skills",
    "certifications", "achievements", "awards", "languages", "interests", "contact",
    "requirements", "responsibilities", "what you will do", "what you'll do", "what you should bring",
    "must have", "must-have", "nice to have", "nice-to-have", "good to have", "preferred", "preferred qualifications",
    "required qualifications", "bonus", "about the role", "who you are", "benefits", "perks",
}


def normalize_space(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").replace(" ", " ")).strip()


def is_heading(line: str) -> bool:
    """A short line such as 'Projects', '## Requirements' or 'NICE TO HAVE:'."""
    text = line.strip().lstrip("#").strip().rstrip(":").strip().lower()
    return bool(text) and len(text) <= 40 and text in HEADING_WORDS


def heading_key(line: str) -> str:
    return line.strip().lstrip("#").strip().rstrip(":").strip().lower()


def split_sections(text: str) -> list[tuple[str, list[str]]]:
    """[(heading or '', [lines])]. Bullet markers are removed from lines."""
    sections: list[tuple[str, list[str]]] = [("", [])]
    for raw in (text or "").splitlines():
        line = raw.strip()
        if not line:
            continue
        if is_heading(line):
            sections.append((heading_key(line), []))
            continue
        line = re.sub(r"^(?:[-*•▪◦●]|\d+[.)])\s+", "", line)
        sections[-1][1].append(line)
    return [(h, lines) for h, lines in sections if lines]


def sentences(line: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?;])\s+", line) if s.strip()]


def contains_phrase(text: str, phrase: str) -> bool:
    """Case- and whitespace-insensitive substring test, used to check that a model copied text rather than inventing it."""
    return normalize_space(phrase).lower() in normalize_space(text).lower()
