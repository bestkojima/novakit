import json
from fastapi.testclient import TestClient
from backend.local import create_local_app

def call(c, run='r1', mid='m1', content='一次函数', retry=None, key='k1', user='alice', thread='t1'):
    opts={'mode':'default'}
    if retry:
        opts['retryOfRunId']=retry
    return c.post('/agui/agent',headers={'Authorization':f'Bearer novakit-local-{user}','Idempotency-Key':key},json={'threadId':thread,'runId':run,'messages':[{'id':mid,'role':'user','content':content}],'forwardedProps':opts})

def ev(r):
    return [json.loads(x[6:]) for x in r.text.splitlines() if x.startswith('data: ')]

def status(c, run, user='alice'):
    return c.get(f'/agui/runs/{run}',headers={'Authorization':f'Bearer novakit-local-{user}'})

def test_normal_and_isolation(tmp_path):
    with TestClient(create_local_app(tmp_path/'db.sqlite3')) as c:
        assert c.get('/agui/capabilities').status_code==401
        r=call(c,content='[[TOOL]] 一次函数')
        e=ev(r)
        assert r.status_code==200 and e[0]['type']=='RUN_STARTED' and e[-1]['type']=='RUN_FINISHED'
        assert [x['seq'] for x in e]==list(range(1,len(e)+1))
        assert [x['type'] for x in e].count('TOOL_CALL_RESULT')==1
        assert status(c,'r1').json()['status']=='completed'
        assert status(c,'r1','bob').status_code==404
        assert call(c,user='bob',run='r2',key='k2').status_code==404
        assert call(c,content='[[TOOL]] 一次函数').json()['runId']=='r1'
        assert call(c,content='不一样').status_code==409

def test_retry_keeps_one_message(tmp_path):
    with TestClient(create_local_app(tmp_path/'db.sqlite3')) as c:
        assert ev(call(c,content='[[FAIL_ONCE]] 一次函数'))[-1]['type']=='RUN_ERROR'
        assert status(c,'r1').json()['retryable'] is True
        retry=call(c,run='r2',key='k2',content='[[FAIL_ONCE]] 一次函数',retry='r1')
        assert ev(retry)[-1]['type']=='RUN_FINISHED'
        assert status(c,'r2').json()['messageId']=='m1'
        assert call(c,run='r3',key='k3',content='[[FAIL_ONCE]] 一次函数',retry='r1').status_code==409

def test_agno_receives_only_scoped_completed_history(tmp_path, monkeypatch):
    from backend.local import LocalModel
    observed = []
    invoke = LocalModel.invoke

    def probe(self, messages, **kwargs):
        observed.append([(m.role, m.content) for m in messages])
        return invoke(self, messages, **kwargs)

    monkeypatch.setattr(LocalModel, "invoke", probe)
    with TestClient(create_local_app(tmp_path / "probe.sqlite3")) as c:
        assert ev(call(c, content="第一问只属 Alice"))[-1]["type"] == "RUN_FINISHED"
        assert ev(call(c, run="r2", key="k2", mid="m2", content="第二问"))[-1]["type"] == "RUN_FINISHED"
        assert ev(call(c, run="r3", key="k3", mid="m3", user="bob", thread="t2", content="Bob 的新会话"))[-1]["type"] == "RUN_FINISHED"
        assert ("user", "第一问只属 Alice") in observed[1]
        assert ("user", "第一问只属 Alice") not in observed[2]
        assert [m for m in observed[1] if m == ("user", "第二问")] == [("user", "第二问")]
        assert any(role == "system" and "数学问题先说明核心概念" in content for role, content in observed[1] if isinstance(content, str))

def test_existing_history_failure_never_calls_model(tmp_path, monkeypatch):
    import sqlite3
    from backend.local import LocalModel
    app = create_local_app(tmp_path / "history.sqlite3")
    with TestClient(app) as c:
        assert ev(call(c))[-1]["type"] == "RUN_FINISHED"

        def broken(*args, **kwargs):
            raise sqlite3.OperationalError("fixture corruption")

        invocations = []
        monkeypatch.setattr(app.state.store, "history", broken)
        monkeypatch.setattr(LocalModel, "invoke", lambda *_, **__: invocations.append(True))
        failed = ev(call(c, run="r2", key="k2", mid="m2"))
        assert failed[-1]["type"] == "RUN_ERROR"
        assert failed[-1]["code"] == "HISTORY_UNAVAILABLE"
        assert invocations == []
        assert status(c, "r2").json()["retryable"] is False
