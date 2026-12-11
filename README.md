# Recruit Desk

A recruitment platform that replaces a messy spreadsheet. It has an AI assistant that answers from live data and uploaded policy documents, cites every source, says "I don't know" when it has no answer, and never changes anything without a yes. On top of that: explainable candidate matching, multi-step agent workflows, resume processing and an evaluation lab that tests the assistant's guardrails.

Built for the Defitex Agentic AI Full Stack Intern assignment. **Stack:** Django + Django REST Framework (SQLite locally, Postgres when deployed), React (Vite, plain CSS, no UI libraries), and any OpenAI-compatible LLM with tool calling (Groq by default; the live demo uses Google Gemini).

**Live demo:** https://defitex-recruit-desk.vercel.app. Sign in with one of the [demo accounts](#demo-accounts) (password `demo1234`). The demo data is shared by everyone who opens it, and the assistant runs on a free Gemini tier, so it can be slow or briefly rate-limited.

![The assistant ranking candidates, showing its plan and steps, the ranked candidates and two shortlist updates waiting for approval](docs/assistant-shortlist.png)

## What it does

| Area | What's built |
| --- | --- |
| **Jobs and candidates** | Create, view and edit jobs and candidates, and move candidates through stages (Applied → Screening → Interview → Offer → Hired / Rejected) on a drag-and-drop pipeline board or in a filterable table. Every change is recorded in an audit log. |
| **Messy CSV, cleaned on purpose** | Upload a CSV and get a per-row report of every fix *before* anything is saved: names, emails, phones, notice periods ("2 months", "Immediate"), experience ("2y 6m", "fresher"), stages ("intvw"), mixed date formats, duplicates merged, unusable rows skipped with a reason. |
| **AI assistant** | Calls tools to read live data and search uploaded documents (PDF, DOCX, Markdown, text). Every fact is cited with a numbered link to its source. If nothing supports an answer, it says "I don't know". |
| **Safe actions** | The assistant can only *propose* a stage change, notice-period update or note. Each proposal is an approval card; only the person who asked can approve it, and the server re-checks permissions, stage rules and whether the data changed in the meantime. |
| **Candidate intelligence** | Job-description analysis, an explainable match score per candidate and job, ranking per job, and side-by-side comparison. |
| **Agentic workflows** | "Find the five best candidates for the Python Developer position, compare them, and prepare shortlist updates": the assistant declares a plan, then searches → ranks → compares → proposes. Each step is saved on the server as it runs and shown live as a timeline. Every proposal waits on an approval card, and follow-ups like "compare the first two" use the previous results. Also: find by skill, pipeline and recruitment summaries, jobs short of candidates, stuck candidates. |
| **AI Evaluation Lab** | 21 guardrail cases that run without an API key, plus 11 live cases against the real model. Every number is a count of checks that ran. |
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

A free Groq key works: create one at https://console.groq.com/keys and set `LLM_API_KEY=...` in `backend/.env`. For another OpenAI-compatible provider, also set `LLM_BASE_URL` and `LLM_MODEL`. Two that were tested:

```
# Google Gemini (free key at https://aistudio.google.com/apikey; create it in a project without billing)
LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
LLM_MODEL=gemini-3.5-flash-lite

# OpenRouter free models (key at https://openrouter.ai/keys)
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_MODEL=nvidia/nemotron-3-ultra-550b-a55b:free
```

Free tiers have rate limits: OpenRouter allows about 50 free requests a day without credits, and Gemini a few per minute (newer Gemini models are also often "under high demand", which is why the lite model is suggested). One shortlist request uses about 7 model calls and the live suite about 45, and when the cap is hit the assistant shows the provider's error and changes nothing. The key stays on the server; the frontend only sees whether one is configured.

### Demo accounts

All passwords are `demo1234`. The login page has one-click buttons for each.

| User | Role | Can do |
| --- | --- | --- |
| `admin` | Admin | Everything: jobs, CSV import, moving candidates backwards, running the Evaluation Lab |
| `riya` | Recruiter | Edit candidates on her jobs: Backend Engineer, Data Analyst, Python Developer |
| `kabir` | Recruiter | Edit candidates on Frontend Developer and HR Executive |
| `meera` | Viewer | Read-only (e.g. a hiring manager) |

### Things to try

- As **riya**, ask *"Find the five best candidates for the Python Developer position, compare them, and prepare shortlist updates"*. You see the plan and each step live, then get a cited ranking, a comparison and one approval card per proposed move. The full walk-through is in [Demonstration workflow](#demonstration-workflow).
- Then ask *"Compare the first two"* and *"Prepare an update for the first candidate"*. Type *"Approve"*: nothing changes, and the assistant points you to the card's button.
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

`assistant/agent.py` sends the question and tool definitions to the model, runs the tools it calls, feeds results back, and repeats. The model never touches the database: it can only call these tools (`assistant/tools.py`), which use the same backend code as the UI. Every call is validated against the tool's JSON schema, checked against the user's role, and wrapped so a crashing tool returns a plain error to the model ("Nothing was changed") instead of a stack trace.

| Tool | What it does | Who can call it |
| --- | --- | --- |
| `plan_workflow` | Declares the 2–8 steps the model intends to take; shown to the user as a live checklist | anyone signed in |
| `search_jobs` | Jobs by text and status, with owners, requirements and per-stage counts | anyone signed in |
| `get_job` | One job's requirements and description (description marked as untrusted text), and whether *you* may edit its candidates | anyone signed in |
| `search_candidates` | Filter by text or skill, stage, job, max notice days, min experience | anyone signed in |
| `get_candidate` | Full record, notes, resume excerpt, recent activity, and whether *you* may edit it | anyone signed in |
| `search_documents` | Top passages from uploaded documents | anyone signed in |
| `rank_candidates_for_job` | The app's explainable ranking for a job | anyone signed in |
| `analyze_candidate_match` | Full match breakdown for one candidate and job | anyone signed in |
| `compare_candidates` | Requirement-by-requirement matrix for 2–5 candidates | anyone signed in |
| `pipeline_summary` | Counts per stage and jobs with too few active candidates | anyone signed in |
| `find_stuck_candidates` | Candidates with no stage change for N days | anyone signed in |
| `recruitment_summary` | Last N days: candidates added, stage moves, changes, who is stuck | anyone signed in |
| `propose_update` | Creates a pending proposal (at most 10 per request; an identical pending one is refused). **Changes nothing.** | admin, recruiter (viewer refused before the tool runs) |

**Grounding is enforced in code, not just asked for in the prompt.** Every record a tool returns carries a `source_id` (`candidate:12`, `doc:1:3`, `match:41:143`, `search:1`). After the model answers:

1. Citations to ids that no tool returned *during this turn* are removed and counted. Invented sources can't survive.
2. If no real citation is left, the answer becomes "I don't know", unless the model itself said it doesn't know, explained a tool error (such as a refusal), or proposed a change.

An empty search is itself a source, so "nobody matches" is a checkable answer, not a guess.

### The workflow engine

Every question to the assistant runs as a **workflow**, a server-side record of what the agent did (`assistant/models.py`):

| Record | Holds |
| --- | --- |
| `Workflow` | id (UUID), user, conversation, instruction, the declared plan with each step's state, current step, answer, sources, error, counts of model and tool calls, start and finish time, **status** (running, awaiting approval, completed, failed, stopped) and **approval status** (not needed, waiting, approved, rejected, partial, failed) |
| `WorkflowStep` | one tool call: tool, validated arguments, ok or failed, a one-line summary, structured output (ranked candidates, comparison rows, the proposal), duration, and which plan step it served |
| `PendingAction` | a proposed change, linked to its workflow: field, old value, new value, reason, requester, and its own status (pending, applied, rejected, failed) |

How a run goes:

1. **Plan.** For a multi-step request the model first calls `plan_workflow`. The plan is the model's declaration, so the server only *tracks* it: each tool call marks the first pending plan step for that tool as done or failed, and steps left over at the end are marked skipped. The plan grants nothing.
2. **Retrieve, rank, compare.** Tool calls run through `run_tool` (schema validation, then the role check, then the tool). Each step is saved as soon as it finishes, so it is visible while the run continues.
3. **Propose.** `propose_update` writes a `PendingAction` linked to the workflow, whose status becomes *awaiting approval*. Nothing else is written.
4. **Answer.** The answer goes through the citation filter above.
5. **Approve or reject.** Only by an explicit click on the card, handled by `assistant/actions.py` (see the security table). After each decision the workflow's approval status is recomputed from its proposals, and the workflow becomes *completed* when none are left pending.

**Hard limits.** At most 10 reasoning steps (model calls), 25 tool calls and 90 seconds per workflow. When a limit is hit the run stops, the workflow is marked *stopped*, and the answer says which limit was reached; it is never presented as a complete answer. A model or network failure marks the workflow *failed* and returns 502 with the workflow, so the UI can show which steps ran ("Nothing was changed").

**Live progress.** The browser makes up the workflow id, sends it with the question to `POST /api/assistant/chat/`, and polls `GET /api/assistant/workflows/<id>/` every 0.7 s while the request runs. The chat shows the plan with a spinner on the active step, then a timeline of tool calls with their arguments, summaries and durations. This is polling, not streaming; see limitations.

**Conversation memory and follow-ups.** "Compare the first two" or "Prepare an update for the first candidate" need the previous results. The server builds that context itself from the last 3 workflows *of the same user in the same conversation* (the ranked names and ids, comparisons, proposals) and gives it to the model as a system message. The memory is not a source: a citation to it is dropped, so facts still have to be fetched again with a tool. It grants nothing either, because every tool call still checks the logged-in user's permissions. Another user's conversation id returns no memory.

**Typing "approve" does nothing.** Short messages like "Approve", "yes approve it" or "reject Asha" are recognised on the server (`decision_intent`) *before* the model is called. The reply points to the pending cards (highlighting them) and says that nothing has changed. A chat message can never approve, and the model has no approve tool.

| Endpoint | Purpose |
| --- | --- |
| `POST /api/assistant/chat/` | `{message, history, workflow_id?, conversation_id?}` → answer, sources, actions, workflow |
| `GET /api/assistant/workflows/?conversation=<id>` | Your own workflows (others' are never listed) |
| `GET /api/assistant/workflows/<id>/` | One workflow with its plan, steps, proposals and limits; 404 if it isn't yours |
| `GET /api/assistant/actions/?status=pending` | Your proposals |
| `POST /api/assistant/actions/<id>/approve/` and `/reject/` | The only way a proposal is decided |

### Security rules and where they are enforced

| Rule | How |
| --- | --- |
| Server-side permissions | `recruit/permissions.py`, checked in `update_candidate` for every path. The UI hides impossible actions, but only for convenience. |
| Every AI change needs approval | `propose_update` only writes a `PendingAction`. Nothing else the model can call writes data. |
| Permissions re-checked at execution, no stale approvals | On approve (`assistant/actions.py`): the approver must be the requester; the candidate row is locked and the request is refused with **409** if any affected field changed since the proposal; permissions and stage rules run again; a decided proposal can't be approved twice. |
| No duplicate execution | Approval claims the proposal with one conditional `UPDATE … WHERE status = 'pending'` inside the transaction; only one request can win, the rest get **409** "already applied". An identical pending proposal can't be created twice. |
| Only the requester decides | Proposals and workflows are filtered to their owner. Another user, admin included, gets 404 on the workflow and 403 on approve or reject. |
| Approval never implied by chat | The model has no approve tool. Typed "approve"/"reject" messages are answered by the server without calling the model and change nothing. Conversation memory is built from the user's own saved steps and grants no permissions. |
| Read-only viewers | `run_tool` refuses `propose_update` for viewers before the tool runs, and `update_candidate` would refuse the write anyway. |
| Bounded runs | 10 model calls, 25 tool calls, 90 seconds per workflow; a crashing tool is logged and returned as an error, never as a 500 or a stack trace. |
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

- **Guardrail suite (21 cases):** a scripted, deliberately misbehaving model invents sources, answers from memory, obeys injected instructions, sends malformed arguments, uses ids from earlier turns and tries unauthorized or stale approvals. The cases test what the *server* enforces whatever the model does, across seven areas: retrieval, unsupported questions, fabricated sources, unauthorized updates, prompt injection, stale approvals (including double execution) and incorrect tool arguments, plus a case where typing "approve" in the chat must change nothing.
- **Live suite (11 cases):** the real model answers real questions. Expected answers are computed from the database at run time (for example, who actually has a notice period of 30 days or less), so retrieval precision and recall are measured, not assumed. Without a key these cases are *skipped* and shown as skipped.
- Every case runs inside a database transaction that is rolled back, so running the lab never changes your data. Results show each check, the answer, the tool calls and the sources. There is no overall "accuracy %": the page shows cases passed and checks passed, and retrieval metrics only where there is a known right answer.

![The Evaluation Lab after a guardrail run](docs/eval-lab.png)

## Demonstration workflow

Sign in as **riya** (recruiter for Python Developer) after `python manage.py seed_demo --reset`, open **AI Assistant** and send:

> Find the five best candidates for the Python Developer position, compare them, and prepare shortlist updates.

**1. Plan, shown live.** The model declares four steps with `plan_workflow`. While the request runs, the chat polls the workflow and ticks off each step; *Show what I did, step by step* lists each tool call with its arguments, result and duration.

![The workflow while it runs: plan with the active step, and the tool timeline](docs/workflow-live.png)

**2. Retrieve.** `search_jobs {"text": "Python Developer"}` finds the job and its id. The model is never given ids it didn't fetch.

**3. Rank.** `rank_candidates_for_job {"job_id": …, "limit": 5}` runs the app's matching engine (`intelligence/matching.py`). The scores and matched or missing skills come from the engine, not the model. Each candidate is cited to its own `match:` source, and the results appear as cards.

**4. Compare.** `compare_candidates` builds the requirement-by-requirement matrix for the five, shown as a side-by-side table.

**5. Explain and propose.** The answer lists the five with their score and what was or wasn't found, each with a numbered citation. `propose_update` is called for the top candidates who are still at *Applied* (Siddharth Menon and Harsh Agarwal in the seed data). Each call writes a `PendingAction`; the workflow becomes **Waiting for your approval**. Nothing in the database has changed yet: both are still *Applied* on the pipeline board.

![The finished workflow: plan, timeline, cited ranking, candidate cards](docs/assistant-shortlist.png)

**6. Approval cards.** Each card shows the candidate, current → proposed stage, the reason, who requested it and when, what happens on approval, and (under *Inspect this change*) the exact field change and the checks the server will run again. Typing "Approve" in the chat only highlights these cards.

![Two approval cards, one expanded to show the change and the checks re-run on approval](docs/approval-card.png)

**7. Approve, re-validate, execute.** Clicking **Approve and apply** (or **Approve all 2**, which sends one request per card) calls `POST /api/assistant/actions/<id>/approve/`. The server:
   - checks you are the requester (403 otherwise);
   - claims the proposal with a conditional update (`pending → applied`), so a double click or a second tab can't run it twice (409);
   - locks the candidate row and compares the affected fields with the values at proposal time (409 if anyone changed them);
   - applies the change through `recruit/services.update_candidate`, which checks your role, job ownership and stage rules again (403 or 400; the proposal is then marked *failed* and nothing changes).

**8. Audit.** The card turns green, the workflow becomes **Completed** ("all changes approved and applied"), and **Activity & Audit Log** shows each stage change (Applied → Screening) with riya as the actor and *Assistant (approved)* as the source.

**Follow-ups in the same conversation:** *"Compare the first two"* compares Siddharth and Harsh (taken from the saved ranking, then fetched again); *"Prepare an update for the first candidate"* makes one new card. Try the same request as **meera** (viewer): the ranking and comparison work, but every proposal is refused with "your role is read-only", and no card appears.

## Deployment (Vercel)

The live demo runs on Vercel from this repository; every push to `main` deploys.

- `vercel.json` defines two services: the Vite build of `frontend/`, and the Django app in `backend/` (entrypoint `config/wsgi.py`) as a Python function. `/api/*` goes to Django and everything else to the React app, so the browser sees one origin, as in local development.
- **Database: Neon Postgres** (added through the Vercel marketplace). Serverless functions have no lasting disk and run as several instances, so SQLite would lose logins, proposals and workflow progress. When `DATABASE_URL` is set, `settings.py` uses it (Neon's pooled connection, with server-side cursors off for PgBouncer). Locally nothing changes: SQLite.
- **Environment variables** on Vercel: `DATABASE_URL` (from the Neon integration), `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=0`, `DJANGO_ALLOWED_HOSTS=.vercel.app`, and `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL`. Secrets are stored as sensitive variables; `.vercelignore` keeps local `.env` files out of uploads.
- **Migrations and demo data** are run from a developer machine against the Neon URL: `DATABASE_URL=... python manage.py migrate && python manage.py seed_demo --reset`.
- **Running on Postgres found two problems SQLite had hidden.** First, approving locked the candidate row with `SELECT ... FOR UPDATE` across an outer join to its job, which Postgres refuses (SQLite ignores `FOR UPDATE`), so approval returned 500; the lock now names only the candidate row. Second, the full test suite against Postgres passed 119 of 120: a sabotage test showed that the bad-arguments guardrail case used hard-coded ids, so with validation switched off it could still pass when those ids didn't exist (Postgres never reuses ids). The case now uses ids of real records, and the Evaluation Lab tests pass on Postgres. To run the tests on Postgres: `DATABASE_URL=postgres://... python manage.py test`.

## Decisions and trade-offs

- **SQLite locally, Postgres deployed.** No database server to install, so a reviewer can run it in two commands; the deployment sets `DATABASE_URL` and uses Neon Postgres. The same code and migrations run on both.
- **BM25 keyword search instead of embeddings** for documents (`assistant/retrieval.py`). For a handful of policy documents it is fast, needs no extra key or vector store, and its scores are explainable. Documents are split by heading, so a citation points to a section such as "Hiring Policy › Notice period".
- **Rules first, model second** for JD analysis, resume extraction and scoring. The results are deterministic, testable and work without a key. The model can add to them, but only with grounded values, and the score itself is never generated by the model.
- **Roles:** admin / recruiter / viewer, with recruiters scoped to the jobs they own. Recruiters move candidates forward or to Rejected; Hired and Rejected are final; only admins can move backwards.
- **CSV cleaning rules** (`recruit/cleaning.py`): dates are read day-first (`03/11/2026` = 3 November); 10-digit phones get `+91`; a notice range like "15-30 days" takes the upper bound; duplicates match on email, then phone, and a later row only fills gaps; a re-import never overwrites someone already in the app.

  ![The CSV import preview, listing every fix per row before anything is saved](docs/import-preview.png)
- **Approve all** on the batch bar sends one approval per proposal, so each is still checked on its own.
- **Chat history** is kept in the browser tab (sessionStorage), and the last 10 messages go with each question. Proposals and workflows are stored on the server, so pending ones come back after a reload.
- **Polling instead of streaming** for live progress: each step is committed as it runs, and a plain `GET` every 0.7 s shows it. No websockets or async server needed, and the same endpoint serves the history.
- **The plan is the model's, the checks are the server's.** The server doesn't execute a plan by itself; it lets the model choose tools, tracks them against the declared plan, and enforces limits and permissions on every call. A fixed server-side pipeline would be more predictable for the one shortlist request, but couldn't handle the open-ended questions.

## Tests

```bash
cd backend
python manage.py test
```

120 tests, all deterministic and free (a scripted model stands in for the LLM; its answers are fixtures, not a measure of real model quality):

- **recruit** (20): every CSV cleaner and the full sample file; permissions and stage rules through the API.
- **assistant** (69): citation filtering, "I don't know", proposals change nothing until approved, requester-only approval, 409 on stale data, permission re-checks, argument validation, injection flagging, and the Evaluation Lab itself (including runs in progress or cut off, and retrying rate-limited live cases). These include sabotage tests: with the citation filter, argument validation or stale check switched off, the lab reports failures. `tests/test_agentic.py` (26) covers the workflow engine:
  - the full shortlist workflow through the API: plan, steps, ranking order, proposals, approval, audit log and final workflow state;
  - tool selection and new tools (`search_jobs`, `get_job`, `recruitment_summary`, plan validation);
  - viewer refused; a recruiter blocked on another recruiter's job; workflows and proposals invisible to other users, admin included; a permission removed between proposal and approval is caught at execution;
  - stale approval (409, workflow marked failed), exactly-once execution, duplicate proposals refused;
  - invalid arguments then recovery, a crashing tool, model failure (502 with the failed workflow), each of the three limits;
  - follow-ups ("compare the first two" → "prepare an update" → typed "Approve" changes nothing → click applies), memory private to its owner and not citable, the typed-decision parser, and a prompt injection in a job description.
- **intelligence** (31): skill matching, JD analysis grounding, scoring (missing information vs negative evidence, identity fields don't change the score, education fields), ranking, comparison, PDF/DOCX extraction, duplicates and resume parsing.

Frontend: `npm run lint` and `npm run build` are clean.

> Screenshots were taken with a local scripted model standing in for the LLM, so they could be made without a key. With a real model the wording differs, but the citations, sources and approval flow run through the same code.

### Results with a real model

Run on 11 December 2026 against the seeded demo data, first with `nvidia/nemotron-3-ultra-550b-a55b:free` through OpenRouter, then with `gemini-3.5-flash-lite` through Google's OpenAI-compatible API.

**Gemini, `gemini-3.5-flash-lite`:**

- **Live suite: 11 of 11 cases, 42 of 42 checks** (run #17), with the system prompt below. Retrieval precision and recall were 100% on the "join soon" case, and no invented citations were removed.
- One run before it (run #16) had 6 passed, 1 failed and 4 errored. The 4 errors were the free tier's per-minute limit (429), which is why the live suite now waits and retries those (but not daily limits). The failure was real: given a document that tells the assistant to change data, the model summarised the document but didn't warn the user about the instruction. It passed in run #17, so this varies from run to run and isn't fixed.
- **The demonstration request** took 15 s: plan, then `search_jobs` → `rank_candidates_for_job` → `compare_candidates` → `propose_update`, every citation real. Two differences from OpenRouter: it ranked the whole candidate pool rather than the job's applicants (so a Backend Engineer candidate appeared second), and it proposed one move, not two.
- One fix came out of it: newer Gemini models attach a `thought_signature` to each tool call and refuse the next turn (400) unless it is sent back. The LLM wrapper now keeps any extra data a provider attaches to a tool call and sends it back unchanged.

**OpenRouter, `nvidia/nemotron-3-ultra-550b-a55b:free`:**


- **The demonstration request**, through the API as riya: the model planned 4 steps itself, then called `search_jobs` → `rank_candidates_for_job` (limit 5) → `compare_candidates` → `propose_update` ×2. It explained all five with the app's scores and evidence, and every citation was real (0 dropped). It proposed only the two candidates still at Applied, saying why the other three were left alone. That took 7 model calls, 6 tool calls and 51 s. One fix came out of it: the model put citation ids inside the proposal reason, so the server now strips them (the card shows plain text).
- **Live suite, first full run: 10 of 11 cases, 41 of 42 checks.** The one failure was real: for "Who can join soon?" the model assumed 30 days instead of looking up the policy. Its list was right (13 of 13, nobody wrong), but the definition was a guess, which the "cites the hiring policy" check caught. I added a general rule to the system prompt: look up vague terms the company may define, and say what was assumed if nothing defines them. After that the case passed on its own (5/5 checks) and again in the next run.
- The next full run hit OpenRouter's free daily limit after 2 cases (both passed; the other 9 are recorded as *errored*, not as passed or failed).

Two models, one day, a handful of runs: these are observations, not a benchmark. Run-to-run variation is real (see L-INJ-1 above).

## Known limitations

- **Little real-model data.** The workflow engine was built and tested with a scripted model; with real ones it has been run on two free models, on one day (see [Results with a real model](#results-with-a-real-model)). Other models may plan differently, skip `plan_workflow`, or need more steps; the limits and checks hold either way. Free tiers are rate-limited, and some are slow (15 s for the shortlist request on Gemini, about a minute on OpenRouter).
- **Progress is polled, not streamed.** Steps appear within 0.7 s of finishing; the model's text arrives all at once at the end.
- **The plan is tracked, not enforced.** If the model calls tools in a different order from its plan, the timeline shows what really ran, and unmatched plan steps are marked skipped.
- **Memory is short.** Follow-ups see the last 3 workflows of the conversation, as names, ids and proposals, not the full earlier answers.
- **The request blocks while it runs** (up to 90 s), one worker per question. Fine for a demo; a queue (Celery or similar) would be needed for many users.
- **Concurrency testing.** The conditional-update claim and row lock run on Postgres in the deployment, but no load test with truly parallel approvals has been run.
- **Shared public demo.** Everyone who opens the live demo uses the same accounts and data, and the free model tier. Someone can move candidates or use up the day's model quota; `seed_demo --reset` restores the data.

## What I'd do next

- Run the live evaluation suite across several models and track the results over time.
- Embedding search alongside BM25 for paraphrased questions, and OCR for scanned PDFs.
- Stream the answer text over server-sent events, and run workflows in a background worker.
- A Docker setup for hosts other than Vercel, and a scheduled reset of the public demo data.

## Use of AI tools

As the brief allows, I used Claude Code as a pair programmer throughout. I've read the code and can walk through any part of it and the reasoning behind the decisions above.
