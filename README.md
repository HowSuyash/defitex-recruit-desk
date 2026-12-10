# Recruit Desk

A small recruitment tracker that replaces a messy spreadsheet, with an AI assistant that answers from live data and uploaded policy documents, cites its sources, says "I don't know" when it has no answer, and never changes anything without a yes.

Built for the Defitex Agentic AI Full Stack Intern assignment. **Stack:** Django + Django REST Framework + SQLite, React (Vite), and any OpenAI-compatible LLM with tool calling (Groq by default).

![The assistant answering "Who can join soon?" with numbered citations](docs/assistant-answer.png)

## What it does

| Part of the brief | What's built |
| --- | --- |
| **01 CRUD app** | Jobs and candidates: create, view, edit, and move through stages (Applied → Screening → Interview → Offer → Hired / Rejected) on a pipeline board or in a filterable table. Every change is recorded in an audit log on the candidate. |
| **Messy CSV, cleaned on purpose** | Upload a CSV and get a per-row report of every fix *before* anything is saved: names, emails, phone numbers, notice periods ("2 months", "Immediate", "15-30 days"), experience ("2y 6m", "fresher", "four years"), stages ("intvw", "Offer declined"), dates in mixed formats, duplicates merged, and unusable rows skipped with a reason. |
| **02 AI chatbot** | Calls tools to read live candidate and job data and to search uploaded documents (PDF, Markdown, text). Every fact is cited with a numbered link to its source. If it finds nothing, it says "I don't know". |
| **03 Safe actions** | The assistant can propose a stage change, a notice-period update or a note. It shows an approval card, and only the person who asked can approve. The server re-checks permissions, stage rules and whether the data changed in the meantime before applying anything. |

## Run it locally

You need **Python 3.12+** and **Node 20+**.

**1. Backend** (from the repo root):

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate     macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # then put your LLM key in .env (Windows: copy .env.example .env)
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

**LLM key:** the chatbot needs a key in `backend/.env`. A free Groq key works: create one at https://console.groq.com/keys and set `LLM_API_KEY=...`. To use another OpenAI-compatible provider, also set `LLM_BASE_URL` and `LLM_MODEL`. Everything else in the app works without a key; the assistant just says it isn't configured.

### Demo accounts

All passwords are `demo1234`. The login page has one-click buttons for each.

| User | Role | Can do |
| --- | --- | --- |
| `admin` | Admin | Everything, including jobs, CSV import, moving candidates backwards |
| `riya` | Recruiter | Edit candidates on the jobs she owns: Backend Engineer, Data Analyst |
| `kabir` | Recruiter | Edit candidates on Frontend Developer and HR Executive |
| `meera` | Viewer | Read-only (e.g. a hiring manager) |

### Things to try

- As **riya**, ask *"Who can join soon?"* The assistant first checks the policy for what "soon" means (30 days), then searches candidates with that limit, and cites both.
- Ask *"Move Pooja Sharma to the offer stage"*, then approve the card. The change appears in her history as "via assistant, approved".
- Ask *"Move Meghna Iyer to interview"* as riya: she's on kabir's job, so the assistant explains it isn't allowed. As **meera**, every change is refused.
- Ask *"What is the salary band for a Data Analyst?"* The policy doesn't say, so the answer is "I don't know".
- As **admin**, run `python manage.py seed_demo --reset --skip-csv`, then import `sample_data/candidates_messy.csv` on the **Import CSV** page to see the cleaning report.

## How it works

```
React (Vite)  ──/api──▶  Django REST Framework
                           ├── recruit/     jobs, candidates, roles, stage rules, CSV cleaning, audit log
                           └── assistant/   agent loop, tools, document search, pending actions
                                   │
                                   └──▶ LLM (OpenAI-compatible chat completions with tool calling)
```

**One write path.** Every change to a candidate goes through `recruit/services.py::update_candidate`, whether it comes from a form, the CSV importer or an approved assistant action. Permission checks, stage-transition rules and the audit log live there once, so the assistant can never do something the user couldn't do by hand.

**The agent loop** (`assistant/agent.py`) sends the question and tool definitions to the model, runs whatever tools it calls, feeds the results back, and repeats (max 6 steps). The tools (`assistant/tools.py`):

| Tool | What it does |
| --- | --- |
| `search_candidates` | Filter by text, stage, job, max notice days, min experience |
| `get_candidate` | Full record, notes, recent activity, and whether *you* may edit it |
| `list_jobs` | Jobs, owners and per-stage counts |
| `search_documents` | Top passages from uploaded documents |
| `propose_update` | Creates a pending action. **Changes nothing.** |

**Grounding is enforced in code, not just asked for in the prompt.** Every record a tool returns carries a `source_id` (`candidate:12`, `doc:1:3`, `search:1`). After the model answers:

1. Citations to ids that no tool returned during this turn are removed. Made-up sources can't survive.
2. If no real citation is left, the answer is replaced with "I don't know", unless the model itself said it doesn't know, explained a tool error (such as a permission refusal), or proposed a change.

An empty search result is itself a source (`search:1`), so "nobody matches" is a checkable answer, not a guess.

**Safe actions.** `propose_update` checks permissions and stage rules up front, so you're never asked to approve something that would fail, and stores the proposal with the current values. On **Approve**, the server:
- checks that you are the person who asked,
- locks the candidate row and refuses with 409 if any affected field changed since the proposal,
- re-runs the permission and stage checks (the job may have been reassigned),
- applies the change through the same `update_candidate` path and logs it as "via assistant".

![An approval card for a proposed stage change](docs/assistant-approval.png)

## Decisions and trade-offs

- **SQLite + Django.** No database server to install, so a reviewer can run it in two commands. The ORM makes swapping to Postgres a settings change.
- **BM25 keyword search instead of embeddings** for documents (`assistant/retrieval.py`). For a handful of policy documents it is fast, needs no extra API key or vector store, and its scores are explainable. Documents are split by heading, so a citation points to a section such as "Hiring Policy › Notice period", not a whole file. Replacing `search_chunks` with embeddings would not touch anything else.
- **Roles:** admin / recruiter / viewer, with recruiters scoped to the jobs they own. That makes "only what the user may change" concrete and testable rather than all-or-nothing.
- **Stage rules:** recruiters move candidates forward or to Rejected; Hired and Rejected are final. Only admins can move backwards (to fix mistakes).
- **CSV cleaning rules** (`recruit/cleaning.py`, one small function per field):
  - dates are read day-first (`03/11/2026` = 3 November), as Indian spreadsheets write them;
  - 10-digit phone numbers get `+91`;
  - a notice range like "15-30 days" takes the upper bound, because it's better to under-promise a joining date;
  - duplicates match on email, then phone, and a later row only fills gaps; a second email or phone is kept in the notes rather than lost;
  - a re-import never overwrites someone already in the app; that row is reported as skipped so a person decides.
- **The UI hides impossible moves** (e.g. a recruiter can't pick an earlier stage), but that is only convenience: the server enforces every rule regardless.
- **Chat history** is kept in the browser tab (sessionStorage) and the last 10 messages are sent with each question. Proposals are stored on the server, so pending ones show up again after a reload.

## Tests

```bash
cd backend
python manage.py test
```

43 tests, under a second. They cover every CSV cleaner and the full sample file, the permission and stage rules through the API, document chunking and ranking, and the agent. The agent tests use a scripted fake model, so they're deterministic and free. They check the parts that are ours: citations are validated, uncited answers become "I don't know", a proposal changes nothing until approved, only the requester can approve, and approval fails if permissions or data changed in between.

Frontend: `npm run lint` and `npm run build` are clean.

> The screenshots above were taken with a local scripted model standing in for the LLM, so they run without a key. With Groq the wording varies, but the citations, sources and approval flow are the same code path.

## What I'd do next

- Embedding search alongside BM25 for paraphrased questions, and OCR for scanned PDFs.
- An evaluation set of real recruiter questions to measure answer quality across models.
- Streaming responses, and showing the agent's tool steps live while it works.
- Postgres and a Docker setup for deployment.

## Use of AI tools

As the brief allows, I used Claude Code as a pair programmer throughout. I've read the code and can walk through any part of it and the reasoning behind the decisions above.
