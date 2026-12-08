"""Local fixture only. Bind to loopback; these sample identities are not production authentication."""
import secrets
import tempfile
from dataclasses import dataclass
from pathlib import Path

from agno.agent import Agent
from agno.metrics import MessageMetrics
from agno.models.base import Model
from agno.models.message import Message
from agno.models.response import ModelResponse

from backend.service import create_app, fail

_PROFILES = ("alice", "bob")

def authenticate(request):
    scheme, _, value = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() == "bearer":
        for account in _PROFILES:
            if secrets.compare_digest(value.encode(), ("novakit-local-" + account).encode()):
                return "fixture:" + account
    fail(401, "UNAUTHENTICATED", "需要本地验收访问凭据。")

def card_check() -> str:
    """Run a deterministic read-only math card setup check."""
    return "card_ready"

@dataclass
class LocalModel(Model):
    id: str = "novakit-deterministic"
    name: str = "NovaKit test fixture"
    provider: str = "Local test (no network)"

    def invoke(self, messages, **kwargs):
        user_index = next((i for i in range(len(messages) - 1, -1, -1) if messages[i].role == "user"), None)
        marker = str(messages[user_index].content) if user_index is not None else ""
        if user_index is not None and "[[TOOL]]" in marker and not any(m.role == "tool" for m in messages[user_index + 1:]):
            return ModelResponse(role="assistant", tool_calls=[
                {"id": "fixture-check", "type": "function", "function": {"name": "card_check", "arguments": "{}"}}
            ], response_usage=MessageMetrics())
        content = "本地验收回复：" + marker.replace("[[TOOL]]", "").replace("[[FAIL_ONCE]]", "").strip()
        return ModelResponse(role="assistant", content=content, response_usage=MessageMetrics())

    async def ainvoke(self, *args, **kwargs):
        return self.invoke(*args, **kwargs)

    def invoke_stream(self, *args, **kwargs):
        yield self.invoke(*args, **kwargs)

    async def ainvoke_stream(self, *args, **kwargs):
        yield self.invoke(*args, **kwargs)

    def _parse_provider_response(self, response, **kwargs):
        return response

    def _parse_provider_response_delta(self, response):
        return response

def run_local(prompt, owner, thread, history, content, retry=False):
    if "[[FAIL_ONCE]]" in content and not retry:
        raise RuntimeError("local fixture failure")
    messages = []
    for question, answer in history:
        messages += [Message(role="user", content=question), Message(role="assistant", content=answer)]
    messages.append(Message(role="user", content=content))
    agent = Agent(model=LocalModel(), instructions=[prompt], tools=[card_check], telemetry=False, add_history_to_context=False)
    result = agent.run(messages, user_id=owner, session_id=thread)
    if not isinstance(result.content, str) or not result.content:
        raise RuntimeError("No local agent output")
    tool = any(x.tool_name == "card_check" and not x.tool_call_error for x in (result.tools or []))
    return result.content, tool

def create_local_app(path):
    return create_app(path, authenticate, run_local)

app = create_local_app(Path(tempfile.mkdtemp(prefix="novakit-v14-")) / "novakit.sqlite3")
