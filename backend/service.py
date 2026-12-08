"""Same-origin AG-UI adapter for NovaKit's local acceptance service."""
import asyncio
import hashlib
import json
import re
import sqlite3
from contextlib import contextmanager
from typing import Annotated, Literal

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

ID = Annotated[str, StringConstraints(min_length=1, max_length=96, pattern=r"^[A-Za-z0-9_.:-]+$")]
RULES = {"default": ("default-v1", "用简洁中文回答。数学问题先说明核心概念，再给一个例子。")}
ERRORS = {"MODEL_ERROR": "本轮生成失败，可手动重试。", "HISTORY_UNAVAILABLE": "当前会话历史暂不可读取。"}

def fail(status, code, message):
    raise HTTPException(status, detail={"code": code, "message": message})

class InputMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: ID
    role: Literal["user"]
    content: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=8192)]

class Props(BaseModel):
    model_config = ConfigDict(extra="ignore")
    mode: ID = "default"
    retryOfRunId: ID | None = None

class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")
    threadId: ID
    runId: ID
    messages: list[InputMessage] = Field(min_length=1, max_length=1)
    forwardedProps: Props = Field(default_factory=Props)
    tools: list = Field(default_factory=list, max_length=0)
    context: list = Field(default_factory=list, max_length=0)
    state: dict = Field(default_factory=dict, max_length=0)

class Store:
    def __init__(self, path):
        self.path = str(path)
        with self.db() as c:
            c.executescript("""
            CREATE TABLE IF NOT EXISTS threads(id TEXT PRIMARY KEY, owner TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS messages(thread_id TEXT NOT NULL,id TEXT NOT NULL,content TEXT NOT NULL,
              PRIMARY KEY(thread_id,id));
            CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, owner TEXT NOT NULL, thread_id TEXT NOT NULL,message_id TEXT NOT NULL,
              parent_id TEXT UNIQUE, idem TEXT NOT NULL, fingerprint TEXT NOT NULL, version TEXT NOT NULL,prompt_hash TEXT NOT NULL,
              status TEXT NOT NULL, content TEXT NOT NULL DEFAULT '', error_code TEXT, UNIQUE(owner,idem));
            CREATE UNIQUE INDEX IF NOT EXISTS active_run ON runs(thread_id) WHERE status='running';
            """)

    @contextmanager
    def db(self):
        c = sqlite3.connect(self.path, timeout=5)
        c.row_factory = sqlite3.Row
        try:
            with c:
                yield c
        finally:
            c.close()

    def accept(self, owner, key, body):
        m = body.messages[0]
        props = body.forwardedProps
        fingerprint = hashlib.sha256(body.model_dump_json().encode()).hexdigest()
        with self.db() as c:
            c.execute("BEGIN IMMEDIATE")
            old = c.execute("SELECT * FROM runs WHERE owner=? AND idem=?", (owner, key)).fetchone()
            if old:
                if old["fingerprint"] != fingerprint:
                    fail(409, "IDEMPOTENCY_CONFLICT", "请求键已用于另一请求。")
                return dict(old), False
            thread = c.execute("SELECT owner FROM threads WHERE id=?", (body.threadId,)).fetchone()
            if thread and thread["owner"] != owner:
                fail(404, "NOT_FOUND", "没有找到该会话。")
            if props.mode not in RULES:
                fail(422, "PROMPT_UNAVAILABLE", "当前回答模式不可用。")
            version, prompt = RULES[props.mode]
            if not prompt.strip():
                fail(503, "PROMPT_UNAVAILABLE", "当前回答模式不可用。")
            if c.execute("SELECT 1 FROM runs WHERE thread_id=? AND status='running'", (body.threadId,)).fetchone():
                fail(409, "THREAD_BUSY", "本会话已有请求在运行。")
            if c.execute("SELECT 1 FROM runs WHERE id=?", (body.runId,)).fetchone():
                fail(409, "RUN_CONFLICT", "运行 ID 已被使用。")
            if props.retryOfRunId:
                parent = c.execute("SELECT * FROM runs WHERE id=? AND owner=? AND thread_id=?",
                                   (props.retryOfRunId, owner, body.threadId)).fetchone()
                if not parent:
                    fail(404, "NOT_FOUND", "没有找到该运行。")
                child = c.execute("SELECT 1 FROM runs WHERE parent_id=?", (props.retryOfRunId,)).fetchone()
                if parent["status"] != "failed" or parent["error_code"] != "MODEL_ERROR" or parent["message_id"] != m.id or child:
                    fail(409, "NOT_RETRYABLE", "该运行不能再次重试。")
                orig = c.execute("SELECT content FROM messages WHERE thread_id=? AND id=?",
                                 (body.threadId, m.id)).fetchone()
                if not orig or orig["content"] != m.content:
                    fail(409, "MESSAGE_CONFLICT", "重试不能修改原问题。")
            else:
                if c.execute("SELECT 1 FROM messages WHERE thread_id=? AND id=?", (body.threadId, m.id)).fetchone():
                    fail(409, "MESSAGE_CONFLICT", "此消息已经提交。")
                if not thread:
                    c.execute("INSERT INTO threads VALUES (?,?)", (body.threadId, owner))
                c.execute("INSERT INTO messages VALUES (?,?,?)", (body.threadId, m.id, m.content))
            c.execute("""INSERT INTO runs(id,owner,thread_id,message_id,parent_id,idem,fingerprint,version,prompt_hash,status)
                         VALUES (?,?,?,?,?,?,?,?,?,'running')""",
                      (body.runId, owner, body.threadId, m.id, props.retryOfRunId, key, fingerprint, version,
                       hashlib.sha256(prompt.encode()).hexdigest()))
            row = dict(c.execute("SELECT * FROM runs WHERE id=?", (body.runId,)).fetchone())
            row["_prompt"] = prompt
            return row, True

    def history(self, row):
        with self.db() as c:
            rows = c.execute("""SELECT m.content as question,r.content as answer
                    FROM runs r JOIN messages m ON m.thread_id=r.thread_id AND m.id=r.message_id
                    WHERE r.thread_id=? AND r.owner=? AND r.status='completed' AND r.message_id!=?
                    ORDER BY r.rowid DESC LIMIT 6""", (row["thread_id"], row["owner"], row["message_id"])).fetchall()
        history = []
        remaining = 12000
        for prev in rows:
            size = len(prev["question"]) + len(prev["answer"])
            if size > remaining:
                break
            remaining -= size
            history.append((prev["question"], prev["answer"]))
        return history[::-1]

    def read(self, owner, run):
        with self.db() as c:
            row = c.execute("SELECT * FROM runs WHERE id=? AND owner=?", (run, owner)).fetchone()
            if not row:
                fail(404, "NOT_FOUND", "没有找到该运行。")
            return dict(row)

    def finish(self, run, status, content, err=None):
        with self.db() as c:
            return c.execute("UPDATE runs SET status=?,content=?,error_code=? WHERE id=? AND status='running'",
                             (status, content, err, run)).rowcount == 1

def view(store, row):
    retryable = False
    if row["status"] == "failed" and row["error_code"] == "MODEL_ERROR":
        with store.db() as c:
            retryable = c.execute("SELECT 1 FROM runs WHERE parent_id=?", (row["id"],)).fetchone() is None
    result = {"runId": row["id"], "threadId": row["thread_id"], "messageId": row["message_id"],
              "assistantMessageId": "assistant:" + row["id"], "status": row["status"],
              "content": row["content"], "retryable": retryable}
    if row["error_code"]:
        result["error"] = {"code": row["error_code"], "message": ERRORS[row["error_code"]]}
    return result

def create_app(path, authenticate, model_run):
    app = FastAPI(title="NovaKit local development", docs_url=None, redoc_url=None, openapi_url=None)
    store = Store(path)
    app.state.store = store
    tasks = set()

    @app.get("/agui/health")
    async def health():
        return {"ok": True, "provider": "local-fixture"}

    @app.get("/agui/capabilities")
    async def caps(request: Request):
        authenticate(request)
        return {"historyMode": "server", "memory": "not_configured", "cancelSupported": False, "resumeSupported": False,
                "modes": [{"id": "default", "label": "通用"}]}

    @app.get("/agui/runs/{run}")
    async def status(run: ID, request: Request):
        return view(store, store.read(authenticate(request), run))

    @app.post("/agui/agent")
    async def agent(body: Input, request: Request, idempotency_key: Annotated[str | None, Header()] = None):
        owner = authenticate(request)
        if not idempotency_key or not re.fullmatch(r"[A-Za-z0-9_.:-]{1,96}", idempotency_key):
            fail(400, "IDEMPOTENCY_REQUIRED", "缺少有效的 Idempotency-Key。")
        row, new = await asyncio.to_thread(store.accept, owner, idempotency_key, body)
        if not new:
            return view(store, row)
        run, thread, m = row["id"], row["thread_id"], body.messages[0]
        assistant = "assistant:" + run
        queue = asyncio.Queue()
        seq = 0

        def emit(event, **kwargs):
            nonlocal seq
            seq += 1
            frame = {"type": event, "runId": run, "threadId": thread, "seq": seq, **kwargs}
            queue.put_nowait("data: " + json.dumps(frame, ensure_ascii=False, separators=(",", ":")) + "\n\n")

        async def produce():
            content = ""
            error = None
            emit("RUN_STARTED")
            try:
                try:
                    history = await asyncio.to_thread(store.history, row)
                except sqlite3.Error:
                    error = "HISTORY_UNAVAILABLE"
                    raise
                answer, tool = await asyncio.to_thread(model_run, row["_prompt"], owner, thread, history, m.content, row["parent_id"] is not None)
                if tool:
                    tid = "tool:" + run
                    emit("TOOL_CALL_START", toolCallId=tid, toolCallName="知识卡检查", parentMessageId=assistant)
                    emit("TOOL_CALL_END", toolCallId=tid)
                    emit("TOOL_CALL_RESULT", toolCallId=tid, messageId="result:" + run, role="tool", content="已完成只读检查。")
                emit("TEXT_MESSAGE_START", messageId=assistant, role="assistant")
                for pos in range(0, len(answer), 24):
                    delta = answer[pos:pos + 24]
                    content += delta
                    emit("TEXT_MESSAGE_CONTENT", messageId=assistant, delta=delta)
                    await asyncio.sleep(0)
                emit("TEXT_MESSAGE_END", messageId=assistant)
                if await asyncio.to_thread(store.finish, run, "completed", content):
                    emit("RUN_FINISHED")
            except Exception:
                code = error or "MODEL_ERROR"
                if await asyncio.to_thread(store.finish, run, "failed", content, code):
                    emit("RUN_ERROR", code=code, message=ERRORS[code])
            finally:
                queue.put_nowait(None)

        task = asyncio.create_task(produce())
        tasks.add(task)
        task.add_done_callback(tasks.discard)

        async def stream():
            while (item := await queue.get()) is not None:
                yield item

        return StreamingResponse(stream(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    return app
