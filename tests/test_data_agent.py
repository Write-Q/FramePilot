from fastapi.testclient import TestClient
from sqlalchemy import text

from app.data_agent import chunks
from app.data_embedding import DataSettings
from app.main import create_app


def test_offsets():
    assert list(chunks('字'*480)) == [(0, 480)]
    assert list(chunks('字'*481)) == [(0, 480), (416, 481)]


def test_data_retrieval(database_url):
    with TestClient(create_app(database_url=database_url, data_settings=DataSettings(model='hash'))) as client:
        with client.app.state.stories.repo.engine.begin() as conn:
            if not conn.scalar(text("SELECT EXISTS (SELECT FROM pg_extension WHERE extname='vector')")):
                import pytest
                pytest.skip('需要 pgvector')
            conn.execute(text("""INSERT INTO fp_projects(id,snapshot,max_calls,created_at)
                                 VALUES ('a','{}',1,now()),('b','{}',1,now())"""))
        a, b = ['/api/projects/' + p + '/data' for p in 'ab']
        body = '🌲' * 480 + '北门每天九点开馆'
        source = dict(title='场馆', body=body)
        assert client.post(a+'/sources', json=dict(title=' ', body='x')).status_code == 422
        assert client.post(a+'/sources', json=source).json()['version'] == 1
        assert not client.post(a+'/sources', json=source).json()['created']
        client.post(b+'/sources', json=dict(title='秘密', body='北门每天九点开馆'))
        query = dict(query='北门每天九点开馆', limit=1)
        hit = client.post(a+'/search', json=query).json()[0]
        assert hit['title'] == '场馆' and hit['ordinal'] == 2
        assert hit['quote'] == body[hit['begin_at']:hit['end_at']]
        path = '/versions/{version_id}/chunks/{ordinal}'.format(**hit)
        assert client.get(b+path).status_code == 404
        assert client.post(a+'/sources', json=dict(title='场馆', body='十点开馆')).json()['version'] == 2
        assert client.get(a+'/sources').json()[0]['version'] == 2
        assert client.post(a+'/search', json=query).json()[0]['version'] == 2
        assert client.get(a+path).json()['body'] == body
        assert client.get('/api/projects/missing/data/sources').status_code == 404


def test_data_browser(database_url, monkeypatch):
    import os
    import shutil
    import socket
    import subprocess
    import time
    from threading import Thread
    import pytest
    import uvicorn
    from tests.test_story import FakeModel
    from tests.test_storyboard_generation import Planner

    node = shutil.which('node')
    if not node or subprocess.run([node, '-e', "require.resolve('playwright')"], capture_output=True).returncode:
        pytest.skip('需要 Node 和 Playwright')
    monkeypatch.setenv('FRAMEPILOT_DATA_ANSWER_KEY_ENV', 'QA_FIXTURE_KEY')
    monkeypatch.setenv('QA_FIXTURE_KEY', 'not-a-real-key')
    app = create_app(database_url=database_url, provider=FakeModel(), data_settings=DataSettings(model='hash'),
                     storyboard_provider=Planner(), data_planner=Planner(dict(answer='北门每天九点开馆',evidence=[1])))
    listener = socket.socket()
    listener.bind(('127.0.0.1', 0))
    url = f'http://127.0.0.1:{listener.getsockname()[1]}'
    server = uvicorn.Server(uvicorn.Config(app, host='127.0.0.1', log_level='error'))
    web = Thread(target=lambda: server.run(sockets=[listener]), daemon=True)
    web.start()
    try:
        deadline = time.monotonic() + 15
        while not server.started:
            assert web.is_alive() and time.monotonic() < deadline
            time.sleep(.05)
        with app.state.stories.repo.engine.connect() as conn:
            if not conn.scalar(text("SELECT EXISTS (SELECT FROM pg_extension WHERE extname='vector')")):
                pytest.skip('需要 pgvector')
        subprocess.run([node, 'tests/data-workbench.cjs'], check=True, timeout=50,
                       env=dict(os.environ, FRAMEPILOT_UI_URL=url))
    finally:
        server.should_exit = True
        web.join(10)


def test_reindex_preserves_citations(database_url):
    from fastapi import FastAPI
    from types import SimpleNamespace
    from sqlalchemy import create_engine
    from app.data_agent import CharacterEmbedding, make_router

    engine = create_engine(database_url)
    with engine.begin() as conn:
        conn.execute(text("""INSERT INTO fp_projects(id,snapshot,max_calls,created_at)
                             VALUES ('a','{}',1,now()),('b','{}',1,now())"""))
        vector = conn.scalar(text("SELECT EXISTS (SELECT FROM pg_extension WHERE extname='vector')"))
    app = FastAPI()
    app.state.stories = SimpleNamespace(repo=SimpleNamespace(engine=engine))
    model = CharacterEmbedding()
    app.include_router(make_router(model, settings=DataSettings(model='hash')))
    a = '/api/projects/a/data'
    try:
        with TestClient(app) as client:
            doc = dict(title='开馆', body='周一闭馆')
            vid = client.post(a+'/sources', json=doc).json()['version_id']
            path = '/versions/'+vid
            model.name = 'second-model'
            assert not client.get(a+'/sources').json()[0]['indexed']
            if vector:
                assert client.post(a+'/search', json=dict(query='周一')).status_code == 409
            assert client.post('/api/projects/b/data'+path+'/reindex').status_code == 404
            assert client.post(a+path+'/reindex').json()['version_id'] == vid
            assert client.get(a+'/sources').json()[0]['indexed']
            with engine.connect() as conn:
                assert conn.scalar(text('SELECT count(*) FROM fp_data_embeddings')) == 2
            if vector:
                assert client.post(a+'/search', json=dict(query='周一')).json()[0]['model'] == model.name
            assert client.post(a+'/sources', json=dict(doc, body='周二闭馆')).json()['version'] == 2
            assert client.post(a+path+'/reindex').status_code == 409
            assert client.get(a+path+'/chunks/1').json()['body'] == doc['body']
            model.encode_documents = lambda values: [[0.0] * 1024]
            assert client.post(a+'/sources', json=doc).status_code == 502
            assert client.get(a+'/sources').json()[0]['version'] == 2
    finally:
        engine.dispose()


def test_migrate_legacy_index(database_url):
    from alembic import command
    from alembic.config import Config
    from app.database import ROOT
    from sqlalchemy import create_engine
    from sqlalchemy.exc import IntegrityError
    import pytest

    cfg = Config(str(ROOT / 'alembic.ini'))
    cfg.attributes['database_url'] = database_url
    command.downgrade(cfg, '0015_data_sources')
    engine = create_engine(database_url)
    try:
        with engine.begin() as conn:
            conn.execute(text("""
                INSERT INTO fp_data_versions VALUES
                (gen_random_uuid(), 'a','T',1,'正文','legacy',480,64)
            """))
            conn.execute(text("""
                INSERT INTO fp_data_chunks SELECT id,1,0,2,array_fill(1::real, ARRAY[1024])
                FROM fp_data_versions
            """))
        command.upgrade(cfg, 'head')
        with engine.connect() as conn:
            assert conn.execute(text("""
                SELECT model,dimensions,embedding[1024] FROM fp_data_embeddings
            """)).one() == ('legacy', 1024, 1)
        for value in ('ARRAY[1.0]', 'array_fill(0::real, ARRAY[1024])',
                      "array_fill('NaN'::real, ARRAY[1024])"):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(text('UPDATE fp_data_embeddings SET embedding='+value))
        command.downgrade(cfg, '0015_data_sources')
        with engine.connect() as conn:
            assert conn.scalar(text('SELECT embedding[1024] FROM fp_data_chunks')) == 1
    finally:
        engine.dispose()
