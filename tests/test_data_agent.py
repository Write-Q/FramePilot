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
