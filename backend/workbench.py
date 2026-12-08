"""Local, single-process NovaKit workbench with no shell or remote model access.

Launch with uvicorn backend.workbench:app --host 127.0.0.1. Set
NOVAKIT_WORKBENCH_DB for persistent state; this demo does not implement
authentication and must not be exposed to a network or shared users.
"""
import asyncio
from contextlib import asynccontextmanager, closing, contextmanager, suppress
from html import escape
import json
import logging
import os
from pathlib import Path
import re
import sqlite3
import tempfile
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, StringConstraints

from backend.workbench_conversation import Conversations

LOG = logging.getLogger(__name__)
PREFIX = "/workbench-api"
STAGES = ("整理任务要求", "生成执行方案", "检查并保存产物")
ARTIFACT_PATH = "artifacts/执行方案.md"
DB_SCHEMA = """
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY, name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), title TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tasks_by_project ON tasks(project_id);
CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id),
    status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed')),
    payload TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_run ON runs(task_id)
    WHERE status IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS runs_by_task ON runs(task_id);
"""

SmallText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
PromptText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
NoteText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ProjectInput(Input):
    name: SmallText


class TaskInput(Input):
    title: SmallText


class RunInput(Input):
    prompt: PromptText


class ReviewInput(Input):
    decision: Literal["approved", "changes_requested"]
    note: NoteText | None = None


def _markdown_text(source: str) -> str:
    """Treat user strings as literal display text, never as authored markup."""
    # Remove control characters (but keep newlines via whitespace folding).
    literal = " ".join("".join(c for c in source if c.isprintable() or c.isspace()).split())
    return re.sub(r"([\\`*_{\[\]}()#+.!|~-])", r"\\\1", escape(literal, quote=False))


def _render_artifact(title: str, prompt: str, review_note: str | None) -> str:
    """Convert concrete request clauses into an editable, reviewable outline."""
    clauses = [clause.strip() for clause in re.split(r"[\n。；;！？!?]+", prompt) if clause.strip()]
    clauses = clauses or [prompt]
    shown = clauses[:8]
    sections = [f"# {_markdown_text(title)}", "", "## 任务原文", "", _markdown_text(prompt), ""]
    if review_note:
        sections.extend(("## 上轮审阅意见", "", _markdown_text(review_note), ""))
    sections.extend(("## 执行清单", ""))
    sections.extend(f"{i}. [ ] 处理：{_markdown_text(clause)}" for i, clause in enumerate(shown, 1))
    if len(shown) < len(clauses):
        sections.append(f"{len(shown) + 1}. [ ] 补充处理任务原文中其余要求。")
    sections.extend((
        "", "## 验收清单", "",
        "- [ ] 逐条核对产物是否覆盖原始要求。",
        "- [ ] 将待确认信息和未完成项明确标出。",
        "- [ ] 保留可复查的过程及结果，并提交审阅。",
        "", "> 本地规则生成的方案草稿，尚未执行清单中的任务。", "",
    ))
    return "\n".join(sections)


class Store:
    def __init__(self, db: Path):
        self.db = db

    @contextmanager
    def tx(self, write=False):
        with closing(sqlite3.connect(self.db, timeout=1.0)) as conn:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON")
            with conn:
                conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
                yield conn

    def initialize(self):
        self.db.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.db)) as conn:
            conn.executescript(DB_SCHEMA)
        # This process owns workers. Restarts invalidate persisted in-flight jobs.
        with self.tx(write=True) as conn:
            for row in conn.execute("SELECT payload FROM runs WHERE status IN ('queued', 'running')"):
                run = json.loads(row["payload"])
                mark_failed(run, "本地服务重启，之前的运行已中断。")
                self.save_run(conn, run)

    @staticmethod
    def require_project(conn, id):
        project = conn.execute("SELECT id, name FROM projects WHERE id = ?", (id,)).fetchone()
        if project is None:
            raise HTTPException(404, "项目不存在")
        return dict(project)

    @staticmethod
    def require_task(conn, id):
        row = conn.execute("SELECT id, project_id, title FROM tasks WHERE id = ?", (id,)).fetchone()
        if row is None:
            raise HTTPException(404, "任务不存在")
        return row

    @staticmethod
    def task_summary(conn, row):
        latest = conn.execute(
            "SELECT status FROM runs WHERE task_id = ? ORDER BY rowid DESC LIMIT 1", (row["id"],)
        ).fetchone()
        return {
            "id": row["id"], "projectId": row["project_id"], "title": row["title"],
            "status": latest["status"] if latest else "idle",
        }

    @staticmethod
    def require_run(conn, task_id, run_id):
        row = conn.execute("SELECT payload FROM runs WHERE task_id = ? AND id = ?", (task_id, run_id)).fetchone()
        if row is None:
            raise HTTPException(404, "运行不存在")
        return json.loads(row["payload"])

    @staticmethod
    def save_run(conn, run):
        conn.execute("UPDATE runs SET status = ?, payload = ? WHERE id = ?",
                     (run["status"], json.dumps(run, ensure_ascii=False), run["id"]))

    def persist(self, run):
        with self.tx(write=True) as conn:
            self.save_run(conn, run)


def mark_failed(run, message: str):
    run["status"] = "failed"
    run["logs"].append(message)
    for step in run["steps"]:
        if step["status"] == "running":
            step.update(status="failed", detail=message)
            break
    else:
        for step in run["steps"]:
            if step["status"] == "queued":
                step.update(status="failed", detail=message)
                break


def make_app(db: str | Path, *, step_delay: float = 0.4) -> FastAPI:
    store = Store(Path(db))
    conversations = Conversations(store)
    jobs: set[asyncio.Task] = set()

    @asynccontextmanager
    async def lifespan(_app):
        store.initialize()
        conversations.initialize()
        try:
            yield
        finally:
            pending = tuple(jobs)
            for job in pending:
                job.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
            await conversations.shutdown()

    app = FastAPI(title="NovaKit Local Workbench", lifespan=lifespan)
    app.include_router(conversations.router)

    @app.get(PREFIX + "/projects")
    async def projects():
        with store.tx() as conn:
            return {"projects": [dict(row) for row in conn.execute("SELECT id, name FROM projects ORDER BY rowid")]}

    @app.post(PREFIX + "/projects", status_code=201)
    async def create_project(data: ProjectInput):
        project = {"id": uuid4().hex, "name": data.name}
        with store.tx(write=True) as conn:
            conn.execute("INSERT INTO projects (id, name) VALUES (:id, :name)", project)
        return project

    @app.get(PREFIX + "/projects/{project_id}/tasks")
    async def tasks(project_id: str):
        with store.tx() as conn:
            store.require_project(conn, project_id)
            rows = conn.execute(
                "SELECT id, project_id, title FROM tasks WHERE project_id = ? ORDER BY rowid", (project_id,)
            )
            return {"tasks": [store.task_summary(conn, row) for row in rows]}

    @app.post(PREFIX + "/projects/{project_id}/tasks", status_code=201)
    async def create_task(project_id: str, data: TaskInput):
        task_id = uuid4().hex
        with store.tx(write=True) as conn:
            store.require_project(conn, project_id)
            conn.execute("INSERT INTO tasks (id, project_id, title) VALUES (?, ?, ?)", (task_id, project_id, data.title))
            return store.task_summary(conn, store.require_task(conn, task_id))

    @app.get(PREFIX + "/tasks/{task_id}")
    async def task_detail(task_id: str):
        with store.tx() as conn:
            task = store.task_summary(conn, store.require_task(conn, task_id))
            rows = conn.execute("SELECT payload FROM runs WHERE task_id = ? ORDER BY rowid", (task_id,))
            return {**task, "runs": [json.loads(row["payload"]) for row in rows]}

    async def execute(title, prompt, prior, run):
        try:
            run["status"] = "running"
            for i, step in enumerate(run["steps"]):
                step["status"] = "running"
                run["logs"].append(f"开始：{step['label']}")
                store.persist(run)
                await asyncio.sleep(step_delay)
                if i == 0:
                    detail = f"已读取 {len(prompt)} 字符的任务要求。"
                elif i == 1:
                    previous_note = prior.get("reviewNote") if prior.get("review") == "changes_requested" else None
                    draft = _render_artifact(title, prompt, previous_note)
                    detail = "本地规则已生成 Markdown 草稿。"
                else:
                    if not draft.startswith("# ") or "## 验收清单" not in draft or len(draft.encode("utf-8")) > 65536:
                        raise ValueError("Artifact failed shape constraints")
                    run["artifact"] = {"path": ARTIFACT_PATH, "before": prior.get("artifact", {}).get("after", ""), "after": draft}
                    run["status"] = "completed"
                    detail = f"结构检查通过，产物已保存：{ARTIFACT_PATH}"
                step.update(status="completed", detail=detail)
                run["logs"].append(detail)
                store.persist(run)
        except asyncio.CancelledError:
            mark_failed(run, "本地服务关闭，运行已中断。")
            with suppress(sqlite3.Error):
                store.persist(run)
            raise
        except Exception as exc:
            LOG.error("Local workbench run failed (%s)", type(exc).__name__)
            run.pop("artifact", None)
            mark_failed(run, "本地任务执行失败。")
            with suppress(sqlite3.Error):
                store.persist(run)

    @app.post(PREFIX + "/tasks/{task_id}/runs", status_code=202)
    async def start_run(task_id: str, data: RunInput):
        run = {
            "id": uuid4().hex, "prompt": data.prompt, "status": "queued",
            "steps": [{"label": label, "status": "queued"} for label in STAGES], "logs": [],
        }
        with store.tx(write=True) as conn:
            task = store.require_task(conn, task_id)
            active = conn.execute(
                "SELECT 1 FROM runs WHERE task_id = ? AND status IN ('queued','running')", (task_id,)
            ).fetchone()
            if active:
                raise HTTPException(409, "该任务已有运行在进行中")
            previous = conn.execute(
                "SELECT payload FROM runs WHERE task_id = ? AND status = 'completed' ORDER BY rowid DESC LIMIT 1", (task_id,)
            ).fetchone()
            prior = json.loads(previous["payload"]) if previous else {}
            snapshot = json.dumps(run, ensure_ascii=False)
            conn.execute(
                "INSERT INTO runs (id, task_id, status, payload) VALUES (?, ?, 'queued', ?)", (run["id"], task_id, snapshot)
            )
        job = asyncio.create_task(execute(task["title"], data.prompt, prior, run))
        jobs.add(job)
        job.add_done_callback(jobs.discard)
        return json.loads(snapshot)

    @app.get(PREFIX + "/tasks/{task_id}/runs/{run_id}")
    async def run_detail(task_id: str, run_id: str):
        with store.tx() as conn:
            return store.require_run(conn, task_id, run_id)

    @app.post(PREFIX + "/tasks/{task_id}/runs/{run_id}/review")
    async def review(task_id: str, run_id: str, data: ReviewInput):
        with store.tx(write=True) as conn:
            run = store.require_run(conn, task_id, run_id)
            if run["status"] != "completed":
                raise HTTPException(409, "只能审阅已完成的运行")
            run["review"] = data.decision
            if data.note:
                run["reviewNote"] = data.note
            else:
                run.pop("reviewNote", None)
            store.save_run(conn, run)
            return run

    return app


app = make_app(os.environ.get("NOVAKIT_WORKBENCH_DB") or Path(tempfile.gettempdir()) / "novakit-workbench" / "local.sqlite3")
