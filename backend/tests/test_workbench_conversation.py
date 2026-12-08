"""Through-the-API tests for task-scoped working conversations."""
from time import monotonic, sleep

from fastapi.testclient import TestClient

from backend.workbench import make_app


def create_task(client, title):
    p = client.post("/workbench-api/projects", json={"name": title}).json()
    return client.post(f"/workbench-api/projects/{p['id']}/tasks", json={"title": title}).json()["id"]


def conversation(task_id):
    return f"/workbench-api/tasks/{task_id}/conversation"


def submit(client, task_id, turn_id, content):
    response = client.post(conversation(task_id) + "/turns", json={"id": turn_id, "content": content})
    assert response.status_code == 202, response.text
    return response.json()


def wait_for_turn(client, task_id, turn_id):
    deadline = monotonic() + 5
    while monotonic() < deadline:
        response = client.get(conversation(task_id))
        assert response.status_code == 200
        turn = next(turn for turn in response.json()["turns"] if turn["id"] == turn_id)
        if turn["status"] in ("completed", "failed"):
            return turn
        sleep(0.015)
    raise AssertionError("Turn did not finish")


def test_persisted_history_is_passed_to_real_agno_model_once_and_task_scoped(tmp_path, monkeypatch):
    # Inspect the incoming Agno model request, rather than inferring history from a reply.
    from backend.workbench_conversation import ConversationModel

    observed = []
    real_invoke = ConversationModel.invoke

    def spy(self, messages, **kwargs):
        observed.append([(m.role, m.content) for m in messages if m.role in ("user", "assistant")])
        return real_invoke(self, messages, **kwargs)

    monkeypatch.setattr(ConversationModel, "invoke", spy)
    db = tmp_path / "test.db"
    with TestClient(make_app(db, step_delay=0)) as client:
        first = create_task(client, "任务一")
        other = create_task(client, "任务二")
        assert client.get(conversation(first)).json() == {"turns": []}
        assert submit(client, first, "turn-1", "我们要备课，一次函数")["status"] == "queued"
        t1 = wait_for_turn(client, first, "turn-1")
        assert t1["status"] == "completed", t1
        submit(client, other, "turn-1", "外部任务不得串入")
        t_other = wait_for_turn(client, other, "turn-1")
        assert t_other["status"] == "completed", t_other
        assert submit(client, first, "turn-1", "我们要备课，一次函数") == t1
        assert client.post(conversation(first) + "/turns", json={"id": "turn-1", "content": "更改内容"}).status_code == 409
    with TestClient(make_app(db, step_delay=0)) as client:
        submit(client, first, "turn-2", "继续上一轮")
        t2 = wait_for_turn(client, first, "turn-2")
        assert t2["status"] == "completed", t2
        assert "一次函数" in t2["assistant"]
        assert observed == [
            [("user", "我们要备课，一次函数")],
            [("user", "外部任务不得串入")],
            [("user", "我们要备课，一次函数"), ("assistant", t1["assistant"]), ("user", "继续上一轮")],
        ]
        assert [t["id"] for t in client.get(conversation(first)).json()["turns"]] == ["turn-1", "turn-2"]
        assert client.get(conversation("not-a-task")).status_code == 404
        assert client.post(conversation("not-a-task") + "/turns", json={"id": "one", "content": "a"}).status_code == 404


def test_tool_only_reports_actual_task_artifact(tmp_path):
    with TestClient(make_app(tmp_path / "test.db", step_delay=0)) as client:
        main = create_task(client, "任务一")
        other = create_task(client, "任务二")
        run = client.post(f"/workbench-api/tasks/{main}/runs", json={"prompt": "生成数学教学纲要"}).json()
        deadline = monotonic() + 5
        while monotonic() < deadline:
            artifact_run = client.get(f"/workbench-api/tasks/{main}/runs/{run['id']}").json()
            if artifact_run["status"] == "completed":
                break
            sleep(0.015)
        else:
            raise AssertionError("Artifact task did not finish")
        for task_id in (main, other):
            submit(client, task_id, "view-artifact", "查看任务成果")
        main_turn = wait_for_turn(client, main, "view-artifact")
        other_turn = wait_for_turn(client, other, "view-artifact")
        assert main_turn["status"] == other_turn["status"] == "completed"
        assert len(main_turn["tools"]) == len(other_turn["tools"]) == 1
        assert main_turn["tools"][0]["status"] == "completed"
        assert "执行方案.md" in main_turn["tools"][0]["summary"]
        assert "执行方案.md" in main_turn["assistant"]
        assert "尚无" in other_turn["tools"][0]["summary"]
        assert "尚无" in other_turn["assistant"]
        assert set(main_turn["tools"][0]) == {"id", "label", "status", "summary"}


def test_busy_failure_and_input_preservation(tmp_path, monkeypatch):
    from threading import Event
    from backend import workbench_conversation

    called = Event()
    release = Event()
    real = workbench_conversation.run_conversation

    def fail_once(*args, **kwargs):
        if not called.is_set():
            called.set()
            release.wait(3)
            raise RuntimeError("private provider internals")
        return real(*args, **kwargs)

    monkeypatch.setattr(workbench_conversation, "run_conversation", fail_once)
    with TestClient(make_app(tmp_path / "test.db", step_delay=0)) as client:
        task_id = create_task(client, "错误测试")
        submit(client, task_id, "first", "输入不能丢")
        try:
            assert called.wait(2)
            assert submit(client, task_id, "first", "输入不能丢")["status"] == "running"
            response = client.post(conversation(task_id) + "/turns", json={"id": "next", "content": "继续"})
            assert response.status_code == 409
        finally:
            release.set()
        failed = wait_for_turn(client, task_id, "first")
        assert failed["status"] == "failed"
        assert failed["user"] == "输入不能丢"
        assert failed.get("error") and "private" not in failed["error"]
        submit(client, task_id, "next", "重新发一条")
        assert wait_for_turn(client, task_id, "next")["status"] == "completed"


def test_real_model_history_bounds_and_recovery_of_abandoned_turn(tmp_path, monkeypatch):
    import json
    import sqlite3
    from backend.workbench_conversation import ConversationModel, MAX_PRIOR_CHARS, MAX_PRIOR_TURNS

    real_invoke = ConversationModel.invoke
    observed = []

    def spy(self, messages, **kwargs):
        observed.append([(m.role, m.content) for m in messages if m.role in ("user", "assistant")])
        return real_invoke(self, messages, **kwargs)

    monkeypatch.setattr(ConversationModel, "invoke", spy)
    db = tmp_path / "test.db"
    with TestClient(make_app(db, step_delay=0)) as client:
        task_id = create_task(client, "上下文边界")
        for i in range(MAX_PRIOR_TURNS + 1):
            id = f"turn-{i}"
            submit(client, task_id, id, f"轮次 {i}")
            assert wait_for_turn(client, task_id, id)["status"] == "completed"
        assert observed[-1][0] == ("user", "轮次 0")
        submit(client, task_id, "count", "检查轮数")
        assert wait_for_turn(client, task_id, "count")["status"] == "completed"
        assert len(observed[-1]) == MAX_PRIOR_TURNS * 2 + 1
        assert observed[-1][0] == ("user", "轮次 1")
        for i in range(3):
            id = f"long-{i}"
            submit(client, task_id, id, str(i) * 4000)
            assert wait_for_turn(client, task_id, id)["status"] == "completed"
        submit(client, task_id, "characters", "检查字符数")
        assert wait_for_turn(client, task_id, "characters")["status"] == "completed"
        assert len(observed[-1]) == 5
        assert sum(len(content) for _, content in observed[-1][:-1]) <= MAX_PRIOR_CHARS

    # Simulate a process that stopped without running its lifespan shutdown.
    with sqlite3.connect(db) as conn:
        abandoned = {"id": "abandoned", "user": "已确认的输入", "assistant": "", "status": "queued", "tools": []}
        conn.execute("INSERT INTO workbench_turns VALUES (?, ?, 'queued', ?)", (task_id, "abandoned", json.dumps(abandoned)))
    with TestClient(make_app(db, step_delay=0)) as client:
        past = wait_for_turn(client, task_id, "abandoned")
        assert past["status"] == "failed"
        assert past["user"] == "已确认的输入"
        submit(client, task_id, "after-restart", "重启后发送")
        assert wait_for_turn(client, task_id, "after-restart")["status"] == "completed"
        assert "已确认的输入" not in [content for _, content in observed[-1]]
