"""
A thin wrapper over any OpenAI-compatible chat API with tool calling (Groq by
default). The agent only depends on `chat()`, so tests swap in a scripted fake
and the provider can change with two environment variables.
"""

from dataclasses import dataclass, field

from django.conf import settings


class LLMNotConfigured(RuntimeError):
    pass


class LLMError(RuntimeError):
    pass


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: str  # JSON string, exactly as the model produced it
    # Anything else the provider attached to the call, sent back unchanged with the tool result. Gemini, for
    # one, adds extra_content.google.thought_signature and refuses the next turn (400) without it. Opaque to
    # the app: it is never read, only echoed.
    extra: dict = field(default_factory=dict)


@dataclass
class LLMReply:
    content: str = ""
    tool_calls: list[ToolCall] = field(default_factory=list)


class OpenAICompatibleLLM:
    def __init__(self):
        if not settings.LLM_API_KEY:
            raise LLMNotConfigured(
                "The assistant needs an LLM API key. Set LLM_API_KEY (or GROQ_API_KEY) in backend/.env and restart."
            )
        from openai import OpenAI

        # Free tiers often answer 429/503 ("high demand") for a few seconds. The SDK retries those with
        # exponential backoff; 4 retries ride out a short spike (about 15 s at most) instead of failing the run.
        self.client = OpenAI(api_key=settings.LLM_API_KEY, base_url=settings.LLM_BASE_URL, timeout=60, max_retries=4)
        self.model = settings.LLM_MODEL

    def chat(self, messages: list[dict], tools: list[dict]) -> LLMReply:
        from openai import OpenAIError

        try:
            response = self.client.chat.completions.create(
                model=self.model, messages=messages, tools=tools, tool_choice="auto", temperature=0.1,
            )
        except OpenAIError as exc:
            raise LLMError(f"The language model request failed: {exc}") from exc
        message = response.choices[0].message
        return LLMReply(
            content=message.content or "",
            tool_calls=[ToolCall(tc.id, tc.function.name, tc.function.arguments or "{}", dict(tc.model_extra or {}))
                        for tc in (message.tool_calls or [])],
        )


    def complete_json(self, system: str, user: str):
        """One JSON-only completion. Returns the parsed object, or None if the model did not return valid JSON."""
        from openai import OpenAIError

        try:
            response = self.client.chat.completions.create(
                model=self.model, temperature=0,
                messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
                response_format={"type": "json_object"},
            )
        except OpenAIError as exc:
            raise LLMError(f"The language model request failed: {exc}") from exc
        return parse_json_object(response.choices[0].message.content or "")


def parse_json_object(text: str):
    """Parse the first {...} block in `text`; None if there isn't a valid one."""
    import json

    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        value = json.loads(text[start:end + 1])
    except json.JSONDecodeError:
        return None
    return value if isinstance(value, dict) else None


def llm_configured() -> bool:
    return bool(settings.LLM_API_KEY)


def get_llm():
    return OpenAICompatibleLLM()
