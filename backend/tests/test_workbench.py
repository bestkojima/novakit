"""HTTP acceptance checks for the local, deterministic NovaKit workbench."""
from time import monotonic, sleep

from fastapi.testclient import TestClient

from backend.workbench import make_app


def wait_run(client, task_id, run_id):
    deadline = monotonic() + 5
    while monotonic() < deadline:
        response = client.get(f"/workbench-api/tasks/{task_id}/runs/{run_id}")
        assert response.status_code == 200, response.text
        run = response.json()
        if run["status"] in ("completed", "failed"):
            return run
        sleep(0.015)
    raise AssertionError("Run did not terminate")


def create_task(client, name, title):
    response = client.post("/workbench-api/projects", json={"name": name})
    assert response.status_code == 201, response.text
    project = response.json()
    response = client.post(f'/workbench-api/projects/{project["id"]}/tasks', json={"title": title})
    assert response.status_code == 201, response.text
    task = response.json()
    assert task["projectId"] == project["id"]
    assert task["status"] == "idle"
    return project, task


def start(client, task_id, prompt):
    response = client.post(f"/workbench-api/tasks/{task_id}/runs", json={"prompt": prompt})
    assert response.status_code == 202, response.text
    run = response.json()
    assert run["status"] == "queued"
    assert run["steps"]
    assert not run["logs"]
    return run


def test_run_progress_isolation_review_revision_and_durability(tmp_path):
    db = tmp_path / "test.sqlite3"
    with TestClient(make_app(db, step_delay=0.09)) as client:
        assert client.get("/workbench-api/projects").json() == {"projects": []}
        project, task = create_task(client, "物理", "比较两种学习方案")
        p2, t2 = create_task(client, "数学", "练习设计")
        assert client.get(f'/workbench-api/projects/{project["id"]}/tasks').json() == {"tasks": [task]}
        assert client.get(f'/workbench-api/projects/{p2["id"]}/tasks').json() == {"tasks": [t2]}
        task_id = task["id"]

        run_id = start(client, task_id, "比较两种学习方案，重点关注复习时间。")["id"]
        endpoint = f"/workbench-api/tasks/{task_id}/runs/{run_id}"
        response = client.post(f"/workbench-api/tasks/{task_id}/runs", json={"prompt": "另一个请求"})
        assert response.status_code == 409
        assert client.post(endpoint + "/review", json={"decision": "approved"}).status_code == 409
        assert client.get(f'/workbench-api/tasks/{t2["id"]}/runs/{run_id}').status_code == 404
        assert client.post(f'/workbench-api/tasks/{t2["id"]}/runs/{run_id}/review', json={"decision": "approved"}).status_code == 404

        deadline = monotonic() + 2
        partial = None
        while monotonic() < deadline:
            snapshot = client.get(endpoint).json()
            if snapshot["status"] == "running" and snapshot["logs"]:
                partial = snapshot
                break
            sleep(0.01)
        assert partial is not None
        assert any(step["status"] != "completed" for step in partial["steps"])

        first = wait_run(client, task_id, run_id)
        assert first["status"] == "completed", first
        assert {step["status"] for step in first["steps"]} == {"completed"}
        assert first["artifact"]["before"] == ""
        assert "复习时间" in first["artifact"]["after"]
        assert "方案" in first["artifact"]["path"]
        amendment = client.post(endpoint + "/review", json={"decision": "changes_requested", "note": "加入错题回顾"})
        assert amendment.status_code == 200
        assert amendment.json()["review"] == "changes_requested"
        assert amendment.json()["reviewNote"] == "加入错题回顾"

        second_id = start(client, task_id, "比较两种方案，加入时间表。")["id"]
        second = wait_run(client, task_id, second_id)
        assert second["artifact"]["before"] == first["artifact"]["after"]
        assert "时间表" in second["artifact"]["after"]
        assert "加入错题回顾" in second["artifact"]["after"]
        assert client.post(f"/workbench-api/tasks/{task_id}/runs/{second_id}/review", json={"decision": "approved"}).json()["review"] == "approved"

    with TestClient(make_app(db)) as client:
        persisted = client.get(f"/workbench-api/tasks/{task_id}").json()
        assert persisted["status"] == "completed"
        assert [run["id"] for run in persisted["runs"]] == [run_id, second_id]
        assert persisted["runs"][0]["reviewNote"] == "加入错题回顾"
        assert persisted["runs"][1]["artifact"] == second["artifact"]
        assert persisted["runs"][1]["review"] == "approved"


def test_validation_and_no_raw_input_in_logs(tmp_path):
    with TestClient(make_app(tmp_path / "test.sqlite3", step_delay=0)) as client:
        assert client.post("/workbench-api/projects", json={"name": "  "}).status_code == 422
        assert client.post("/workbench-api/projects", json={"name": "x" * 201}).status_code == 422
        assert client.get("/workbench-api/projects/not-a-project/tasks").status_code == 404
        assert client.get("/workbench-api/tasks/not-a-task").status_code == 404
        _, task = create_task(client, "安全检查", "../《标题》\n新增行")
        task_id = task["id"]
        assert client.post(f"/workbench-api/tasks/{task_id}/runs", json={"prompt": ""}).status_code == 422
        prompt = "核对 <b>标签</b> 与 [外部链接](https://example.com)"
        run = wait_run(client, task_id, start(client, task_id, prompt)["id"])
        assert run["status"] == "completed", run
        assert ".." not in run["artifact"]["path"]
        assert "<b>" not in run["artifact"]["after"]
        assert not any("example.com" in log for log in run["logs"])
        assert client.post(f'/workbench-api/tasks/{task_id}/runs/{run["id"]}/review', json={"decision": "other"}).status_code == 422


def test_shutdown_during_work_does_not_leave_task_permanently_running(tmp_path):
    db = tmp_path / "test.sqlite3"
    with TestClient(make_app(db, step_delay=30)) as client:
        _, task = create_task(client, "中断演示", "生成计划")
        task_id = task["id"]
        run_id = start(client, task_id, "本次执行不会来得及结束")["id"]
        deadline = monotonic() + 2
        while monotonic() < deadline:
            if client.get(f"/workbench-api/tasks/{task_id}/runs/{run_id}").json()["status"] == "running":
                break
            sleep(0.01)
        else:
            raise AssertionError("Run did not enter running state")
    with TestClient(make_app(db, step_delay=0)) as client:
        past = client.get(f"/workbench-api/tasks/{task_id}/runs/{run_id}").json()
        assert past["status"] == "failed"
        assert "artifact" not in past
        assert any("中断" in log for log in past["logs"])
        latest = wait_run(client, task_id, start(client, task_id, "重新执行测试")["id"])
        assert latest["status"] == "completed"
        assert latest["artifact"]["before"] == ""
