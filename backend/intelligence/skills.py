"""
A small, explicit skills vocabulary.

Each canonical skill lists the spellings people actually write ("React.js",
"reactjs"). Matching is a whole-word search, so "sql" does not fire inside
"mysql" and "java" does not fire inside "javascript". Words that are too
ambiguous to match safely (Go, R, C, "rest", "express") are left out or only
matched in unambiguous forms ("golang", "express.js").

Skills that are not in the vocabulary still work: a recruiter can type any
skill on a job and it is matched literally. The vocabulary only adds aliases.
"""

import re
from dataclasses import dataclass

VOCABULARY: dict[str, list[str]] = {
    # Languages
    "Python": ["python"],
    "Java": ["java"],
    "JavaScript": ["javascript", "js", "ecmascript"],
    "TypeScript": ["typescript"],
    "C++": ["c++", "cpp"],
    "C#": ["c#", "csharp"],
    "Go": ["golang"],
    "PHP": ["php"],
    "Kotlin": ["kotlin"],
    "Rust": ["rust"],
    "SQL": ["sql"],
    "Bash": ["bash", "shell scripting"],
    # Web and backend
    "Django": ["django"],
    "Django REST Framework": ["django rest framework", "drf"],
    "Flask": ["flask"],
    "FastAPI": ["fastapi"],
    "Node.js": ["node.js", "nodejs", "node js"],
    "Express.js": ["express.js", "expressjs"],
    "Spring": ["spring boot", "spring"],
    "React": ["react", "react.js", "reactjs"],
    "Angular": ["angular", "angularjs"],
    "Vue": ["vue", "vue.js", "vuejs"],
    "Next.js": ["next.js", "nextjs"],
    "Redux": ["redux"],
    "HTML": ["html", "html5"],
    "CSS": ["css", "css3"],
    "Tailwind CSS": ["tailwind", "tailwind css"],
    "REST APIs": ["rest api", "rest apis", "restful", "restful apis"],
    "GraphQL": ["graphql"],
    "Microservices": ["microservices", "microservice"],
    "Celery": ["celery"],
    "Redis": ["redis"],
    "Kafka": ["kafka"],
    "RabbitMQ": ["rabbitmq"],
    # Data
    "PostgreSQL": ["postgresql", "postgres"],
    "MySQL": ["mysql"],
    "MongoDB": ["mongodb", "mongo"],
    "Pandas": ["pandas"],
    "NumPy": ["numpy"],
    "Excel": ["excel", "ms excel", "microsoft excel", "advanced excel"],
    "Power BI": ["power bi", "powerbi"],
    "Tableau": ["tableau"],
    "Statistics": ["statistics", "statistical analysis"],
    "Data Analysis": ["data analysis", "data analytics"],
    "Data Visualization": ["data visualization", "data visualisation", "dashboards"],
    "ETL": ["etl"],
    "Spark": ["spark", "pyspark", "apache spark"],
    "Machine Learning": ["machine learning", "ml"],
    "Deep Learning": ["deep learning"],
    "NLP": ["nlp", "natural language processing"],
    "TensorFlow": ["tensorflow"],
    "PyTorch": ["pytorch"],
    "scikit-learn": ["scikit-learn", "sklearn"],
    # AI engineering
    "LLMs": ["llm", "llms", "large language models"],
    "RAG": ["rag", "retrieval augmented generation", "retrieval-augmented generation"],
    "Prompt Engineering": ["prompt engineering"],
    "LangChain": ["langchain"],
    "Vector Databases": ["vector database", "vector databases", "pgvector"],
    "AI Agents": ["ai agents", "ai agent", "agentic ai", "tool calling"],
    # Cloud and tooling
    "AWS": ["aws", "amazon web services"],
    "Azure": ["azure"],
    "GCP": ["gcp", "google cloud"],
    "Docker": ["docker"],
    "Kubernetes": ["kubernetes", "k8s"],
    "CI/CD": ["ci/cd", "cicd", "continuous integration"],
    "Git": ["git", "github", "gitlab"],
    "Linux": ["linux"],
    "Unit Testing": ["unit testing", "unit tests", "pytest", "jest", "tdd"],
    "System Design": ["system design"],
    "Data Structures & Algorithms": ["data structures", "algorithms", "dsa"],
    # People, HR and sales
    "Recruitment": ["recruitment", "recruiting", "talent acquisition", "sourcing"],
    "Onboarding": ["onboarding"],
    "Payroll": ["payroll"],
    "HRMS": ["hrms", "hris"],
    "HR Operations": ["hr operations", "hr ops"],
    "Employee Relations": ["employee relations", "employee engagement"],
    "Labour Law": ["labour law", "labor law", "statutory compliance"],
    "Sales": ["sales", "b2b sales", "inside sales"],
    "CRM": ["crm", "salesforce", "hubspot"],
    "Lead Generation": ["lead generation"],
    "Negotiation": ["negotiation"],
    "Communication": ["communication skills", "communication"],
    "Leadership": ["leadership", "team lead", "mentoring"],
    "Stakeholder Management": ["stakeholder management"],
    "Agile": ["agile", "scrum"],
    "Figma": ["figma"],
}

# Having the left skill is evidence for the right one. Shown to the user as
# "implied by", never presented as if the candidate listed it.
IMPLIES = {
    "PostgreSQL": ["SQL"],
    "MySQL": ["SQL"],
    "Django REST Framework": ["Django", "REST APIs"],
    "Django": ["Python"],
    "Flask": ["Python"],
    "FastAPI": ["Python", "REST APIs"],
    "Pandas": ["Python"],
    "Next.js": ["React"],
    "Redux": ["React"],
    "TypeScript": ["JavaScript"],
    "React": ["JavaScript"],
    "Express.js": ["Node.js"],
    "Spring": ["Java"],
    "Kubernetes": ["Docker"],
}

_ALIAS_TO_SKILL = {alias: skill for skill, aliases in VOCABULARY.items() for alias in aliases}
_CANONICAL_LOWER = {skill.lower(): skill for skill in VOCABULARY}


def _pattern(alias: str) -> re.Pattern:
    # Whole-word match that also works for names with symbols (C++, C#, Node.js, CI/CD).
    return re.compile(rf"(?<![A-Za-z0-9]){re.escape(alias)}(?![A-Za-z0-9+#])", re.IGNORECASE)


_PATTERNS = sorted(((alias, _pattern(alias)) for alias in _ALIAS_TO_SKILL), key=lambda p: -len(p[0]))


def canonical(name: str) -> str:
    """Map a free-form skill name to its canonical form. Unknown skills keep the user's spelling."""
    cleaned = re.sub(r"\s+", " ", (name or "").strip())
    key = cleaned.lower()
    return _CANONICAL_LOWER.get(key) or _ALIAS_TO_SKILL.get(key) or cleaned


def parse_skill_list(text: str) -> list[str]:
    """'react.js, Python; postgres' -> ['React', 'Python', 'PostgreSQL'] (deduplicated, order kept)."""
    seen, out = set(), []
    for part in re.split(r"[,;/|\n]", text or ""):
        skill = canonical(part)
        if skill and skill.lower() not in seen:
            seen.add(skill.lower())
            out.append(skill)
    return out


@dataclass
class SkillHit:
    skill: str
    matched: str   # the exact text that was found
    start: int
    end: int


def find_skills(text: str) -> list[SkillHit]:
    """Every vocabulary skill mentioned in `text`, first mention only, in reading order."""
    if not text:
        return []
    taken: list[tuple[int, int]] = []
    hits: dict[str, SkillHit] = {}
    for alias, pattern in _PATTERNS:  # longest aliases first, so "django rest framework" beats "django"
        for m in pattern.finditer(text):
            if any(s < m.end() and m.start() < e for s, e in taken):
                continue
            taken.append((m.start(), m.end()))
            skill = _ALIAS_TO_SKILL[alias]
            if skill not in hits or m.start() < hits[skill].start:
                hits[skill] = SkillHit(skill, m.group(0), m.start(), m.end())
    return sorted(hits.values(), key=lambda h: h.start)


def search_skill(skill: str, text: str) -> SkillHit | None:
    """Find one specific skill (any alias, or its literal name if it is not in the vocabulary)."""
    if not text:
        return None
    aliases = VOCABULARY.get(skill) or [skill]
    best = None
    for alias in aliases:
        m = _pattern(alias).search(text)
        if m and (best is None or m.start() < best.start):
            best = SkillHit(skill, m.group(0), m.start(), m.end())
    return best


def snippet(text: str, start: int, end: int, width: int = 70) -> str:
    """The words around a match, for showing evidence."""
    a = max(0, start - width)
    b = min(len(text), end + width)
    if a > 0:
        a = text.rfind(" ", 0, a) + 1
    if b < len(text):
        space = text.find(" ", b)
        b = space if space != -1 else len(text)
    out = re.sub(r"\s+", " ", text[a:b]).strip()
    return ("…" if a > 0 else "") + out + ("…" if b < len(text) else "")
