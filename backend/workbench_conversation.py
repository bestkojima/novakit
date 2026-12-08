"""Task-scoped local Agno conversations; no network, credentials or shell."""
import asyncio
from contextlib import suppress
from dataclasses import dataclass
import json
import logging
import sqlite3
from typing import Annotated

from agno.agent import Agent
from agno.metrics import MessageMetrics
from agno.models.base import Model
from agno.models.message import Message
from agno.models.response import ModelResponse
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, StringConstraints

LOG = logging.getLogger(__name__)
MAX_PRIOR_TURNS = 6
MAX_PRIOR_CHARS = 12000
ARTIFACT_PRESENT = "已有成果：artifacts/执行方案.md。"
ARTIFACT_MISSING = "当前任务尚无已完成的成果。"
ARTIFACT_READ_ERROR = "暂时无法读取当前任务成果。"
TOOL_QUERIES = {"查看任务成果", "查看成果", "这个任务有哪些成果", "看看任务成果"}
SCHEMA = """
CREATE TABLE IF NOT EXISTS workbench_turns (
    task_id TEXT NOT NULL REFERENCES tasks(id),
    id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed')),
    payload TEXT NOT NULL,
    PRIMARY KEY (task_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS workbench_one_active_turn
    ON workbench_turns(task_id) WHERE status IN ('queued', 'running');
"""

TurnId = Annotated[str, StringConstraints(min_length=1, max_length=128, pattern=r"^[a-zA-Z0-9_-]+$")]
Content = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class TurnInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: TurnId
    content: Content


def _preview(content: str) -> str:
    text = " ".join(content.split())
    return text[:360] + ("…" if len(text) > 360 else "")


@dataclass
class ConversationModel(Model):
    """Deterministic offline provider. Agno still owns message/tool dispatch."""
    id: str = "novakit-task-local"
    name: str = "NovaKit 本地会话"
    provider: str = "Local rules (no network)"

    def invoke(self, messages, **kwargs):
        user_indices = [i for i, message in enumerate(messages) if message.role == "user"]
        current = user_indices[-1]
        text = str(messages[current].content)
        if text.rstrip(" ？?。！!") in TOOL_QUERIES:
            output = next((m.content for m in messages[current + 1:] if m.role == "tool"), None)
            if output is None:
                return ModelResponse(role="assistant", response_usage=MessageMetrics(), tool_calls=[{
                    "id": "artifact-status", "type": "function",
                    "function": {"name": "lookup_task_artifact", "arguments": "{}"},
                }])
            answer = output if output in (ARTIFACT_PRESENT, ARTIFACT_MISSING) else ARTIFACT_READ_ERROR
        elif len(user_indices) > 1:
            previous = _preview(str(messages[user_indices[-2]].content))
            answer = (f"接着上轮「{previous}」，这轮收到「{_preview(text)}」。\n\n"
                      "可以先把这轮要求加进现有目标，列出还缺的信息，再确认交付标准。")
        else:
            answer = (f"这轮目标：{_preview(text)}\n\n"
                      "建议先明确要交付的内容，再列出已有材料和还缺的信息。"
                      "下一条消息可以继续补充要求，或输入「查看任务成果」查看已生成的产物。")
        return ModelResponse(role="assistant", content=answer, response_usage=MessageMetrics())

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


def run_conversation(store, task_id, history, content):
    verified_tool_result = None

    def lookup_task_artifact() -> str:
        """Read only whether the current task has a completed local artifact."""
        nonlocal verified_tool_result
        with store.tx() as conn:
            row = conn.execute(
                "SELECT payload FROM runs WHERE task_id = ? AND status = 'completed' ORDER BY rowid DESC LIMIT 1",
                (task_id,),
            ).fetchone()
        present = bool(row and json.loads(row["payload"]).get("artifact"))
        verified_tool_result = ARTIFACT_PRESENT if present else ARTIFACT_MISSING
        return verified_tool_result

    messages = []
    for previous_user, previous_answer in history:
        messages.extend((Message(role="user", content=previous_user), Message(role="assistant", content=previous_answer)))
    messages.append(Message(role="user", content=content))
    agent = Agent(
        model=ConversationModel(), telemetry=False, add_history_to_context=False,
        tools=[lookup_task_artifact], instructions=["仅在用户明确要求查看任务成果时运行本地只读查询。"],
    )
    run = agent.run(messages, session_id=task_id, user_id="novakit-local-workbench")
    if not isinstance(run.content, str) or not run.content.strip():
        raise RuntimeError("No local conversation output")

    tools = []
    for index, call in enumerate(run.tools or ()):
        if call.tool_name != "lookup_task_artifact":
            continue
        success = not call.tool_call_error and verified_tool_result is not None
        tools.append({
            "id": f"artifact-{index + 1}", "label": "查看任务成果",
            "status": "completed" if success else "failed",
            "summary": verified_tool_result if success else ARTIFACT_READ_ERROR,
        })
    return run.content, tools


class Conversations:
    def __init__(self, store):
        self.store = store
        self.jobs: set[asyncio.Task] = set()
        self.router = APIRouter(prefix="/workbench-api/tasks/{task_id}/conversation")
        self.router.add_api_route("", self.detail, methods=["GET"])
        self.router.add_api_route("/turns", self.create_turn, methods=["POST"], status_code=202)

    def initialize(self):
        with self.store.tx(write=True) as conn:
            for statement in SCHEMA.strip().split(";"):
                if statement.strip():
                    conn.execute(statement)
            rows = conn.execute("SELECT task_id, payload FROM workbench_turns WHERE status IN ('queued', 'running')").fetchall()
            for row in rows:
                turn = json.loads(row["payload"])
                turn.update(status="failed", error="本地服务重新启动，回复中断。")
                self._persist(conn, row["task_id"], turn)

    async def shutdown(self):
        pending = tuple(self.jobs)
        for job in pending:
            job.cancel()
        await asyncio.gather(*pending, return_exceptions=True)

    @staticmethod
    def _persist(conn, task_id, turn):
        conn.execute("UPDATE workbench_turns SET status = ?, payload = ? WHERE task_id = ? AND id = ?",
                     (turn["status"], json.dumps(turn, ensure_ascii=False), task_id, turn["id"]))

    def _save(self, task_id, turn):
        with self.store.tx(write=True) as conn:
            self._persist(conn, task_id, turn)

    @staticmethod
    def _select_history(conn, task_id):
        rows = conn.execute(
            "SELECT payload FROM workbench_turns WHERE task_id = ? AND status = 'completed' ORDER BY rowid DESC LIMIT ?",
            (task_id, MAX_PRIOR_TURNS),
        )
        selected = []
        remaining = MAX_PRIOR_CHARS
        for row in rows:
            turn = json.loads(row["payload"])
            pair = turn["user"], turn["assistant"]
            chars = sum(map(len, pair))
            if remaining < chars:
                break
            selected.append(pair)
            remaining -= chars
        return list(reversed(selected))

    async def detail(self, task_id: str):
        with self.store.tx() as conn:
            self.store.require_task(conn, task_id)
            rows = conn.execute("SELECT payload FROM workbench_turns WHERE task_id = ? ORDER BY rowid", (task_id,))
            return {"turns": [json.loads(row["payload"]) for row in rows]}

    async def create_turn(self, task_id: str, data: TurnInput):
        turn = {"id": data.id, "user": data.content, "assistant": "", "status": "queued", "tools": []}
        # Snapshot exact history inside the same reservation transaction.
        with self.store.tx(write=True) as conn:
            self.store.require_task(conn, task_id)
            previous = conn.execute(
                "SELECT payload FROM workbench_turns WHERE task_id = ? AND id = ?", (task_id, data.id)
            ).fetchone()
            if previous:
                previous_turn = json.loads(previous["payload"])
                if previous_turn["user"] != data.content:
                    raise HTTPException(409, "这条消息的编号已用于其他内容。")
                return previous_turn
            if conn.execute(
                "SELECT 1 FROM workbench_turns WHERE task_id = ? AND status IN ('queued','running')",
                (task_id,),
            ).fetchone():
                raise HTTPException(409, "当前任务还有一条消息正在回复。")
            history = self._select_history(conn, task_id)
            conn.execute("INSERT INTO workbench_turns VALUES (?, ?, 'queued', ?)",
                         (task_id, data.id, json.dumps(turn, ensure_ascii=False)))
        job = asyncio.create_task(self.execute(task_id, history, turn.copy()))
        self.jobs.add(job)
        job.add_done_callback(self.jobs.discard)
        return turn

    async def execute(self, task_id, history, turn):
        try:
            turn["status"] = "running"
            self._save(task_id, turn)
            text, tools = await asyncio.to_thread(run_conversation, self.store, task_id, history, turn["user"])
            turn.update(status="completed", assistant=text, tools=tools)
            self._save(task_id, turn)
        except asyncio.CancelledError:
            turn.update(status="failed", error="本地服务停止，回复中断。")
            with suppress(sqlite3.Error):
                self._save(task_id, turn)
            raise
        except Exception as exc:
            LOG.error("Local conversation failed (%s)", type(exc).__name__)
            turn.update(status="failed", assistant="", tools=[], error="回复没有完成，已保留你的消息。你可以再发一条。")
            with suppress(sqlite3.Error):
                self._save(task_id, turn)
