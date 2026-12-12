from fastapi.testclient import TestClient
from sqlalchemy import text

from app.data_agent import chunks
from app.main import create_app


def test_offsets():
    assert list(chunks('字'*480)) == [(0, 480)]
    assert list(chunks('字'*481)) == [(0, 480), (416, 481)]


def test_data_retrieval(database_url):
    with TestClient(create_app(database_url=database_url)) as client:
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


def test_data_browser(database_url):
    import os
    import shutil
    import socket
    import subprocess
    import time
    from threading import Thread
    import pytest
    import uvicorn
    from tests.test_story import FakeModel

    node = shutil.which('node')
    if not node or subprocess.run([node, '-e', "require.resolve('playwright')"], capture_output=True).returncode:
        pytest.skip('需要 Node 和 Playwright')
    app = create_app(database_url=database_url, provider=FakeModel())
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
