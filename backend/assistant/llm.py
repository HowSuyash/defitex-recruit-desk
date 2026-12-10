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

        self.client = OpenAI(api_key=settings.LLM_API_KEY, base_url=settings.LLM_BASE_URL, timeout=60)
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
            tool_calls=[ToolCall(tc.id, tc.function.name, tc.function.arguments or "{}")
                        for tc in (message.tool_calls or [])],
        )


def get_llm():
    return OpenAICompatibleLLM()
