# Recruit Desk

A recruitment platform that replaces a messy spreadsheet. It has an AI assistant that answers from live data and uploaded policy documents, cites every source, says "I don't know" when it has no answer, and never changes anything without a yes. On top of that: explainable candidate matching, multi-step agent workflows, resume processing and an evaluation lab that tests the assistant's guardrails.

Built for the Defitex Agentic AI Full Stack Intern assignment. **Stack:** Django + Django REST Framework + SQLite, React (Vite, plain CSS, no UI libraries), and any OpenAI-compatible LLM with tool calling (Groq by default).

![The assistant ranking candidates, comparing the top three and preparing two shortlist updates for approval](docs/assistant-shortlist.png)

## What it does

| Area | What's built |
| --- | --- |
| **Jobs and candidates** | Create, view and edit jobs and candidates, and move candidates through stages (Applied → Screening → Interview → Offer → Hired / Rejected) on a drag-and-drop pipeline board or in a filterable table. Every change is recorded in an audit log. |
| **Messy CSV, cleaned on purpose** | Upload a CSV and get a per-row report of every fix *before* anything is saved: names, emails, phones, notice periods ("2 months", "Immediate"), experience ("2y 6m", "fresher"), stages ("intvw"), mixed date formats, duplicates merged, unusable rows skipped with a reason. |
| **AI assistant** | Calls tools to read live data and search uploaded documents (PDF, DOCX, Markdown, text). Every fact is cited with a numbered link to its source. If nothing supports an answer, it says "I don't know". |
| **Safe actions** | The assistant can only *propose* a stage change, notice-period update or note. Each proposal is an approval card; only the person who asked can approve it, and the server re-checks permissions, stage rules and whether the data changed in the meantime. |
| **Candidate intelligence** | Job-description analysis, an explainable match score per candidate and job, ranking per job, and side-by-side comparison. |
| **Multi-step workflows** | "Find the 5 best candidates for Python Developer, compare the top three and prepare shortlist updates": rank → compare → propose, with every proposal waiting for approval. Also: find by skill, pipeline summary, jobs short of candidates, stuck candidates. |
| **AI Evaluation Lab** | 19 guardrail cases that run without an API key, plus 11 live cases against the real model. Every number is a count of checks that ran. |
| **Resume processing** | Upload a PDF or DOCX. You review each extracted value next to the line it came from, see possible duplicates and suggested jobs, then choose to create a new candidate or update an existing one field by field. Nothing is saved until you choose. |

![The dashboard: live counts, candidates by stage, jobs below the minimum of active candidates, and recent activity](docs/dashboard.png)

## Run it locally

You need **Python 3.12+** and **Node 20+**.

**1. Backend** (from the repo root):

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate     macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # optional: put your LLM key in .env (Windows: copy .env.example .env)
python manage.py migrate
python manage.py seed_demo  # demo users, jobs, the messy CSV and a sample hiring policy
python manage.py runserver
```

**2. Frontend** (in a second terminal):

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Vite forwards `/api` to Django on port 8000.

### What needs an API key

Most of the app works without a key; nothing is faked when the key is missing.

| Works without a key | Needs `LLM_API_KEY` |
| --- | --- |
| All CRUD, CSV import, pipeline, audit log | Chatting with the assistant (it says it isn't configured) |
| Match scores, ranking, comparison, JD analysis (rules) | The optional "also ask the model" pass on JD analysis and resume extraction |
| Resume extraction (rules), duplicates, suggested jobs | The **live** suite in the Evaluation Lab (reported as *skipped*, never as passed) |
| The **guardrail** suite in the Evaluation Lab, all tests | |

A free Groq key works: create one at https://console.groq.com/keys and set `LLM_API_KEY=...` in `backend/.env`. For another OpenAI-compatible provider, also set `LLM_BASE_URL` and `LLM_MODEL`. The key stays on the server; the frontend only sees whether one is configured.

### Demo accounts

All passwords are `demo1234`. The login page has one-click buttons for each.

| User | Role | Can do |
| --- | --- | --- |
| `admin` | Admin | Everything: jobs, CSV import, moving candidates backwards, running the Evaluation Lab |
| `riya` | Recruiter | Edit candidates on her jobs: Backend Engineer, Data Analyst, Python Developer |
| `kabir` | Recruiter | Edit candidates on Frontend Developer and HR Executive |
| `meera` | Viewer | Read-only (e.g. a hiring manager) |

### Things to try

- As **riya**, ask *"Find the 5 best candidates for the Python Developer position, compare the top three and prepare shortlist updates"*. You get a cited ranking, a comparison and one approval card per proposed move.
- Open **Jobs → Python Developer** and click a candidate: the score is broken down by component, with each matched skill, where it was found, and what is missing.
- Ask *"Who can join soon?"*: the assistant checks the policy for what "soon" means (30 days), then searches with that limit and cites both.
- Ask *"What is the salary band for a Data Analyst?"*: the policy doesn't say, so the answer is "I don't know".
- As riya, ask to move a candidate on kabir's job: refused. As **meera**, every change is refused.
- On **Resume Upload**, try the files in `sample_data/resumes/`: `siddharth_menon_updated.docx` is flagged as a duplicate of an existing candidate, and `vikram_shah_suspicious.pdf` contains a prompt injection that gets flagged.
- As **admin**, open **AI Evaluation Lab** and press *Run guardrail suite*.
- To see the CSV cleaning report, run `python manage.py seed_demo --reset --skip-csv`, then import `sample_data/candidates_messy.csv` on **Import CSV**.

## How it works

```
React (Vite)  ──/api──▶  Django REST Framework
                           ├── recruit/       jobs, candidates, roles, stage rules, CSV cleaning, audit log
                           ├── intelligence/  skills vocabulary, JD analysis, match scoring, resume extraction
                           └── assistant/     agent loop, tools, safety, document search, approvals, eval lab
                                   │
                                   └──▶ LLM (OpenAI-compatible chat completions with tool calling)
```

**One write path.** Every change to a candidate goes through `recruit/services.py::update_candidate`, whether it comes from a form, the pipeline board, the CSV importer, a resume update or an approved assistant action. Permission checks, stage rules and the audit log live there once, so the assistant can never do anything the user couldn't do by hand.

### The agent

`assistant/agent.py` sends the question and tool definitions to the model, runs the tools it calls, feeds results back, and repeats (up to 10 steps). The model never touches the database: it can only call these tools (`assistant/tools.py`), which use the same backend code as the UI.

| Tool | What it does |
| --- | --- |
| `search_candidates` | Filter by text or skill, stage, job, max notice days, min experience |
| `get_candidate` | Full record, notes, resume excerpt, recent activity, and whether *you* may edit it |
| `list_jobs` | Jobs, owners, requirements and per-stage counts |
| `search_documents` | Top passages from uploaded documents |
| `rank_candidates_for_job` | The app's explainable ranking for a job |
| `analyze_candidate_match` | Full match breakdown for one candidate and job |
| `compare_candidates` | Requirement-by-requirement matrix for 2–5 candidates |
| `pipeline_summary` | Counts per stage and jobs with too few active candidates |
| `find_stuck_candidates` | Candidates with no stage change for N days |
| `propose_update` | Creates a pending proposal (at most 10 per request). **Changes nothing.** |

**Grounding is enforced in code, not just asked for in the prompt.** Every record a tool returns carries a `source_id` (`candidate:12`, `doc:1:3`, `match:41:143`, `search:1`). After the model answers:

1. Citations to ids that no tool returned *during this turn* are removed and counted. Invented sources can't survive.
2. If no real citation is left, the answer becomes "I don't know", unless the model itself said it doesn't know, explained a tool error (such as a refusal), or proposed a change.

An empty search is itself a source, so "nobody matches" is a checkable answer, not a guess.

### Security rules and where they are enforced

| Rule | How |
| --- | --- |
| Server-side permissions | `recruit/permissions.py`, checked in `update_candidate` for every path. The UI hides impossible actions, but only for convenience. |
| Every AI change needs approval | `propose_update` only writes a `PendingAction`. Nothing else the model can call writes data. |
| Permissions re-checked at execution, no stale approvals | On approve (`assistant/actions.py`): the approver must be the requester; the candidate row is locked and the request is refused with **409** if any affected field changed since the proposal; permissions and stage rules run again; a decided proposal can't be approved twice. |
| Tool arguments validated | `assistant/validation.py` checks every call against the tool's JSON schema (types, ranges, enums, unknown keys) before it runs, and returns the error to the model. |
| Model-supplied ids never trusted | Every id is looked up in the database; permissions come from the logged-in user, never from arguments. |
| Prompt injection from documents and records | `assistant/safety.py` wraps document passages, notes and resume text as labelled untrusted data and flags instruction-like text to the model and in the UI. Detection is a tripwire; the real defence is structural: an injected instruction can at most produce a proposal that only the requesting user can approve. |
| Audit log | Every change records who, when, what changed (old → new) and how (UI, import, assistant-approved). See **Activity & Audit Log**. |
| Secrets | The key is read from the environment on the server only. API responses expose only whether a model is configured. |

### Candidate intelligence

The score (`intelligence/matching.py`) is computed by the app, not by the model, so it is the same every time and can be explained line by line:

- **Weights:** required skills 55, preferred skills 15, experience 20, qualifications 10.
- **Evidence:** each skill is found in the skills list, resume text or recruiter notes, with the quote shown. A related skill (PostgreSQL for SQL) counts as half, and the UI says so.
- **Missing information is not negative evidence.** If experience or education isn't recorded, that part is left out and the score reports its coverage ("based on 80% of the criteria"). "Not found in the profile" is worded as such, never as "lacks". A record with no skill data is *not scored* rather than scored 0.
- **Fairness:** only skills, resume text, notes, experience and education are used. Name, contact details, location, source, notice period and stage never affect the score; a test checks that changing them leaves the score unchanged. Ranking orders candidates for a person to review; it never rejects anyone.

JD analysis (`intelligence/requirements.py`) extracts required and preferred skills, experience and qualifications with rules, each with the sentence it came from. If a model is configured it may suggest more, but a suggestion is kept only if it can be found in the job description; dropped ones are listed with the reason. Nothing is saved until the recruiter edits and saves the requirements.

![A match explanation: score by component, skills found with where, and what is missing](docs/match-explained.png)

### Resume processing

`intelligence/resume.py` reads PDF (pypdf) and DOCX (the document XML, no extra dependency). It extracts name, email, phone, location, notice period, experience (stated, or calculated from merged date ranges), skills and education, each with the line it came from. It also checks for duplicates by email, phone (last 10 digits) and name, and ranks open jobs with the same scoring. The optional model pass follows the same rule as JD analysis: kept only if grounded in the resume text. Resume text with injection-like phrases is flagged before anyone saves it.

![Resume review with evidence for each field, a duplicate warning and suggested jobs](docs/resume-review.png)

### AI Evaluation Lab

`assistant/evals.py` holds the cases; run them from **AI Evaluation Lab** (admin) or the command line:

```bash
python manage.py run_evals                   # guardrail suite, no key needed
python manage.py run_evals --suite live      # real model against the demo data
python manage.py run_evals --case G-INJ-1 --verbose-checks
```

- **Guardrail suite (19 cases):** a scripted, deliberately misbehaving model invents sources, answers from memory, obeys injected instructions, sends malformed arguments, uses ids from earlier turns and tries unauthorized or stale approvals. The cases test what the *server* enforces whatever the model does, across seven areas: retrieval, unsupported questions, fabricated sources, unauthorized updates, prompt injection, stale approvals and incorrect tool arguments.
- **Live suite (11 cases):** the real model answers real questions. Expected answers are computed from the database at run time (for example, who actually has a notice period of 30 days or less), so retrieval precision and recall are measured, not assumed. Without a key these cases are *skipped* and shown as skipped.
- Every case runs inside a database transaction that is rolled back, so running the lab never changes your data. Results show each check, the answer, the tool calls and the sources. There is no overall "accuracy %": the page shows cases passed and checks passed, and retrieval metrics only where there is a known right answer.

![The Evaluation Lab after a guardrail run](docs/eval-lab.png)

## Decisions and trade-offs

- **SQLite + Django.** No database server to install, so a reviewer can run it in two commands. Moving to Postgres is a settings change.
- **BM25 keyword search instead of embeddings** for documents (`assistant/retrieval.py`). For a handful of policy documents it is fast, needs no extra key or vector store, and its scores are explainable. Documents are split by heading, so a citation points to a section such as "Hiring Policy › Notice period".
- **Rules first, model second** for JD analysis, resume extraction and scoring. The results are deterministic, testable and work without a key. The model can add to them, but only with grounded values, and the score itself is never generated by the model.
- **Roles:** admin / recruiter / viewer, with recruiters scoped to the jobs they own. Recruiters move candidates forward or to Rejected; Hired and Rejected are final; only admins can move backwards.
- **CSV cleaning rules** (`recruit/cleaning.py`): dates are read day-first (`03/11/2026` = 3 November); 10-digit phones get `+91`; a notice range like "15-30 days" takes the upper bound; duplicates match on email, then phone, and a later row only fills gaps; a re-import never overwrites someone already in the app.

  ![The CSV import preview, listing every fix per row before anything is saved](docs/import-preview.png)
- **Approve all** on the batch bar sends one approval per proposal, so each is still checked on its own.
- **Chat history** is kept in the browser tab (sessionStorage), and the last 10 messages go with each question. Proposals are stored on the server, so pending ones come back after a reload.

## Tests

```bash
cd backend
python manage.py test
```

91 tests, all deterministic and free (a scripted model stands in for the LLM):

- **recruit** (20): every CSV cleaner and the full sample file; permissions and stage rules through the API.
- **assistant** (40): citation filtering, "I don't know", proposals change nothing until approved, requester-only approval, 409 on stale data, permission re-checks, argument validation, injection flagging, the shortlist workflow, and the Evaluation Lab itself. These include sabotage tests: with the citation filter, argument validation or stale check switched off, the lab reports failures.
- **intelligence** (31): skill matching, JD analysis grounding, scoring (missing information vs negative evidence, identity fields don't change the score, education fields), ranking, comparison, PDF/DOCX extraction, duplicates and resume parsing.

Frontend: `npm run lint` and `npm run build` are clean.

> Screenshots were taken with a local scripted model standing in for the LLM, so they could be made without a key. With Groq the wording differs, but the citations, sources and approval flow run through the same code. The live suite has not been run against a real model on this machine because no key was available; run `python manage.py run_evals --suite live` with a key to see it.

## What I'd do next

- Run the live evaluation suite across several models and track the results over time.
- Embedding search alongside BM25 for paraphrased questions, and OCR for scanned PDFs.
- Streaming responses, showing the agent's tool steps live while it works.
- Postgres and a Docker setup for deployment.

## Use of AI tools

As the brief allows, I used Claude Code as a pair programmer throughout. I've read the code and can walk through any part of it and the reasoning behind the decisions above.
