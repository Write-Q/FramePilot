"""Offline adapter contracts plus opt-in local Ollama + pgvector evaluation."""
import json
import os

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import text

from app.data_agent import encode
from app.data_embedding import DataSettings, OllamaEmbedding
from app.main import create_app


def test_config_and_batches(monkeypatch):
    cfg = DataSettings(batch_size=2)
    monkeypatch.setenv('FRAMEPILOT_DATA_BATCH_SIZE', '3')
    assert DataSettings.load().batch_size == 3
    with pytest.raises(ValidationError):
        DataSettings(chunk_size=128, overlap=128)
    batches = []

    def respond(request):
        assert request.url.host == '127.0.0.1'
        if request.url.path == '/api/tags':
            return httpx.Response(200, json={'models': [dict(name=cfg.model, digest=cfg.digest)]})
        assert request.url.path == '/api/embed'
        body = json.loads(request.content)
        assert body['model'] == cfg.model and body['truncate'] is False
        batches.append(body['input'])
        return httpx.Response(200, json=dict(model=cfg.model, embeddings=[[1.0]*1024]*len(body['input'])))

    model = OllamaEmbedding(cfg, httpx.MockTransport(respond))
    assert len(encode(model, ['原文','第二段','末段'])) == 3
    encode(model, ['开放时间'], query=True)
    assert batches[:2] == [['原文','第二段'], ['末段']]
    assert batches[2][0].startswith('Instruct:') and batches[2][0].endswith('Query: 开放时间')


@pytest.mark.parametrize('problem,status', [('timeout',504),('offline',503),('digest',503),
                                          ('count',502),('dimension',502),('nan',502)])
def test_fail_closed(problem, status):
    cfg = DataSettings()

    def respond(request):
        if problem == 'timeout':
            raise httpx.ReadTimeout('private')
        if problem == 'offline':
            raise httpx.ConnectError('private')
        if request.url.path == '/api/tags':
            digest = 'changed' if problem == 'digest' else cfg.digest
            return httpx.Response(200, json={'models': [dict(name=cfg.model, digest=digest)]})
        if problem == 'nan':
            return httpx.Response(200, content=b'{"model":"qwen3-embedding:0.6b","embeddings":[[NaN]]}')
        return httpx.Response(200, json=dict(model=cfg.model, embeddings=[] if problem=='count' else [[1]]))

    with pytest.raises(HTTPException) as exc:
        encode(OllamaEmbedding(cfg, httpx.MockTransport(respond)), ['private'])
    assert exc.value.status_code == status and 'private' not in exc.value.detail


@pytest.mark.skipif(os.getenv('FRAMEPILOT_TEST_OLLAMA') != '1', reason='需要本机 Ollama 和 pgvector')
def test_local_semantics(database_url):
    root = '/api/projects/demo/data'
    examples = [
        ('甲', '用大面积留白和远景构图，画面角落只剩一个渺小的背影。', '怎样凸显孤独感？'),
        ('乙', '场馆每逢星期一谢绝访客，其余日期照常接待。', '周几闭馆？'),
        ('丙', '电池耗尽时请插上充电器，指示灯转绿即可拔掉。', '设备没电了怎么办？'),
        ('丁', '面粉加入酵母与温水，揉匀后静置至体积翻倍。', '做馒头如何发面？'),
    ]
    with TestClient(create_app(database_url=database_url, data_settings=DataSettings(model='hash'))) as old:
        with old.app.state.stories.repo.engine.begin() as conn:
            conn.execute(text("""INSERT INTO fp_projects(id,snapshot,max_calls,created_at)
                                 VALUES ('demo','{}',1,now())"""))
        title, body, _ = examples[0]
        vid = old.post(root+'/sources', json=dict(title=title, body=body)).json()['version_id']
    with TestClient(create_app(database_url=database_url, data_settings=DataSettings())) as client:
        assert client.get(root+'/settings').json()['pgvector']
        response = client.post(root+'/versions/'+vid+'/reindex')
        assert response.status_code == 200, response.text
        assert response.json()['version_id'] == vid
        for title, body, _ in examples[1:]:
            response = client.post(root+'/sources', json=dict(title=title, body=body))
            assert response.status_code == 200, response.text
        for title, body, query in examples:
            response = client.post(root+'/search', json=dict(query=query, limit=1))
            assert response.status_code == 200, response.text
            hit, = response.json()
            print(query, hit['title'], round(hit['score'], 4))
            assert hit['title'] == title and hit['quote'] == body
            assert hit['model'].startswith('ollama/qwen3-embedding:0.6b@')


def test_rechunk_creates_new_version_and_preserves_old_quote(database_url):
    root = '/api/projects/rechunk/data'
    doc = dict(title='短文', body='甲'*100+'乙'*100)
    initial = DataSettings(model='hash')
    with TestClient(create_app(database_url=database_url, data_settings=initial)) as client:
        with client.app.state.stories.repo.engine.begin() as conn:
            conn.execute(text("""INSERT INTO fp_projects(id,snapshot,max_calls,created_at)
                                 VALUES ('rechunk','{}',1,now())"""))
        vid = client.post(root+'/sources', json=doc).json()['version_id']
    changed = DataSettings(model='hash', chunk_size=100, overlap=0)
    with TestClient(create_app(database_url=database_url, data_settings=changed)) as client:
        assert client.get(root+'/settings').json()['chunk_size'] == 100
        assert client.get(root+'/sources').json()[0]['chunk_size'] == 480
        newer = client.post(root+'/versions/'+vid+'/reindex').json()
        assert newer['version'] == 2
        assert client.get(root+'/versions/'+vid+'/chunks/1').json()['quote'] == doc['body']
        assert client.get(root+'/versions/'+newer['version_id']+'/chunks/2').json()['quote'] == '乙'*100
