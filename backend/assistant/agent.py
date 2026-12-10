"""
The agent loop: ask the model, run the tools it calls, feed results back,
repeat until it answers. Then check the answer before the user sees it.

Grounding rules, enforced here in code rather than trusted to the prompt:
1. A citation is kept only if a tool returned that source id during this turn.
   Made-up or stale ids are removed.
2. An answer must cite at least one real source, unless it says "I don't know",
   reports a tool error (e.g. "not allowed"), or proposes a change. Anything
   else is replaced with an honest "I don't know".
"""

import json
import re

from django.utils import timezone

from recruit.permissions import role_of

from .llm import get_llm
from .tools import TOOL_SPECS, ToolContext, run_tool

MAX_STEPS = 6
MAX_HISTORY = 10

DONT_KNOW = (
    "I don't know. I can only answer from the candidate data and the uploaded documents, and I couldn't find "
    "a sourced answer to that. Try asking about candidates, jobs, or the hiring policy."
)

SYSTEM_PROMPT = """You are the recruiting assistant inside a small applicant-tracking app.
Today is {today}. You are helping {username}, whose role is {role}.

How to answer:
1. Use tools to get facts. Never answer about candidates, jobs or company policy from memory.
   - Candidates and jobs: search_candidates, get_candidate, list_jobs.
   - Rules, policy and process: search_documents.
   - Some questions need both. For "who can join soon?", first check the policy for what "soon" means, then search candidates with that notice limit.
2. Cite every fact with its source_id in square brackets right after it, like: Priya Nair has a 30-day notice period [candidate:4].
   Use only source_ids that tools returned in this turn. Earlier messages may contain ids, but re-check facts with tools before citing them.
   If a candidate search finds nobody, say so and cite the search itself, like: No open candidates have a notice period under 15 days [search:1].
3. If the tools do not give you the answer, say "I don't know" and say what you checked. Never guess or fill gaps.
4. You cannot change data directly. If the user asks for a change, call propose_update. Then say that nothing has changed until they approve the card shown below your message. Never claim a change was made.
5. If a tool returns an error, such as a permission error, explain it plainly.
6. Be brief. Use a short bulleted list ("- ") when naming several candidates. No tables or headings.
"""

MARKER_RE = re.compile(r"\[([^\[\]]+)\]")
SOURCE_ID_RE = re.compile(r"^(?:candidate|job|doc|search):\d+(?::\d+)?$")
ADMITS_RE = re.compile(r"\bI (?:don't|do not|don’t) know\b|\bI (?:couldn't|could not|can't|cannot) find\b", re.I)


def check_citations(answer: str, valid_ids: set[str]) -> tuple[str, list[str]]:
    """Keep citations that point at real sources from this turn; drop the rest. Returns (text, cited ids in order)."""
    cited: list[str] = []

    def replace(match):
        parts = [p.strip() for p in re.split(r"[,;]", match.group(1))]
        if not all(SOURCE_ID_RE.match(p) for p in parts):
            return match.group(0)  # ordinary brackets, not a citation
        kept = [p for p in parts if p in valid_ids]
        for p in kept:
            if p not in cited:
                cited.append(p)
        return "".join(f"[{p}]" for p in kept)

    text = MARKER_RE.sub(replace, answer)
    return re.sub(r"[ \t]+([.,;:])", r"\1", text).strip(), cited


def _history_messages(history) -> list[dict]:
    messages = []
    for item in (history or [])[-MAX_HISTORY:]:
        role = item.get("role")
        content = str(item.get("content", ""))[:2000]
        if role in ("user", "assistant") and content:
            messages.append({"role": role, "content": content})
    return messages


def run_agent(user, message: str, history=None, llm=None) -> dict:
    llm = llm or get_llm()
    ctx = ToolContext(user=user)
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT.format(
            today=timezone.localdate().isoformat(), username=user.username, role=role_of(user))},
        *_history_messages(history),
        {"role": "user", "content": message},
    ]
    trace = []          # which tools ran, shown in the UI so the user can see the agent's steps
    tool_errors = False
    answer = ""

    for _ in range(MAX_STEPS):
        reply = llm.chat(messages, TOOL_SPECS)
        if not reply.tool_calls:
            answer = reply.content
            break
        messages.append({
            "role": "assistant",
            "content": reply.content or "",
            "tool_calls": [
                {"id": tc.id, "type": "function", "function": {"name": tc.name, "arguments": tc.arguments}}
                for tc in reply.tool_calls
            ],
        })
        for tc in reply.tool_calls:
            result = run_tool(ctx, tc.name, tc.arguments)
            if "error" in result:
                tool_errors = True
            trace.append({"tool": tc.name, "arguments": tc.arguments, "ok": "error" not in result})
            messages.append({"role": "tool", "tool_call_id": tc.id, "content": json.dumps(result, default=str)})
    else:
        answer = "I couldn't finish that within my step limit. Try asking a narrower question."

    answer, cited = check_citations(answer, set(ctx.sources))
    grounded = bool(cited)
    if not cited and not (ctx.actions or tool_errors or ADMITS_RE.search(answer)):
        answer = DONT_KNOW

    return {
        "answer": answer,
        "grounded": grounded,
        "sources": [ctx.sources[s] for s in cited],
        "actions": ctx.actions,
        "trace": trace,
    }
