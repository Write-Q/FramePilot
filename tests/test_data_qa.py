import json

from fastapi.testclient import TestClient
from sqlalchemy import text
import httpx
import pytest

from app.data_embedding import DataSettings
from app.data_qa import Grounded, respond
from app.main import create_app
from app.production.chat import ChatPlanner
from tests.test_production_contracts import model_config
from tests.test_story import FakeModel


def test_api_roles_budget_and_evidence(database_url, monkeypatch):
    requests = []
    monkeypatch.setenv('FP_ROUTE_KEY', 'route-test')
    monkeypatch.setenv('FP_ANSWER_KEY', 'answer-test')

    def endpoint(request):
        body = json.loads(request.content)
        requests.append((request.url.host, request.headers['authorization'], body))
        payload = json.loads(body['messages'][1]['content'])
        if request.url.host == 'route.example.test':
            assert set(payload) == {'question'}
            result = dict(action='create' if '创作' in payload['question'] else 'retrieve')
        elif 'sources' in payload:
            result = dict(answer='周一闭馆。', evidence=[1])
        else:
            result = dict(idea='月台的回声')
        return httpx.Response(200, json={'choices': [{'finish_reason': 'stop', 'message': {
            'content': json.dumps(result)}}], 'usage': {'total_tokens': 14}})

    with httpx.Client(transport=httpx.MockTransport(endpoint)) as transport, TestClient(create_app(
        database_url=database_url, provider=FakeModel(), data_settings=DataSettings(model='hash'),
        data_planner=ChatPlanner(client=transport),
    )) as client:
        with client.app.state.stories.repo.engine.begin() as conn:
            conn.execute(text("""INSERT INTO fp_projects(id,snapshot,max_calls,created_at)
                                 VALUES ('a','{}',4,now()),('b','{}',1,now())"""))
        root = '/api/projects/a/data'
        body = dict(query='周一', mode='bm25', auto=True)
        for role in ('route', 'answer'):
            config = model_config() | dict(purpose='data_'+role, model=role+'-model',
                base_url='https://'+role+'.example.test/v1', api_key_env='FP_'+role.upper()+'_KEY')
            profile = client.post('/api/production/model-profiles', json=config).json()
            body[role+'_profile'] = dict(profile_id=profile['id'], version=1)
        assert client.post(root+'/ask', json=dict(body, route_profile=body['answer_profile'])).status_code == 422
        assert client.post('/api/projects/missing/data/ask', json=body).status_code == 404
        client.post('/api/projects/b/data/sources', json=dict(title='仅乙', body='周一秘密'))
        empty = client.post(root+'/ask', json=dict(body, auto=False)).json()
        assert empty['status'] == 'insufficient' and not requests
        vid = client.post(root+'/sources', json=dict(title='开放', body='周一闭馆。')).json()['version_id']
        reply = client.post(root+'/ask', json=body)
        assert reply.status_code == 200, reply.text
        citation, = reply.json()['citations']
        assert citation['version_id'] == vid and citation['excerpts'] == ['周一闭馆。']
        assert [(host, token) for host, token, _ in requests] == [
            ('route.example.test','Bearer route-test'),('answer.example.test','Bearer answer-test')]
        assert '秘密' not in json.dumps(requests, ensure_ascii=False)
        assert client.post(root+'/ask', json=dict(body, query='自由创作')).json() == dict(
            status='creative', answer='月台的回声', citations=[], retrieved=False,
            models=dict(data_answer='answer-model', data_route='route-model'))
        assert client.post(root+'/ask', json=body).status_code == 429
        assert len(requests) == 4
        assert client.post(root+'/search', json=dict(query='周一', mode='bm25')).status_code == 200


@pytest.mark.parametrize('evidence,answer', [([], '猜测'), ([0], '错误'), ([2], '错误'), ([1], '门票100元')])
def test_invalid_citations_abstain(evidence, answer):
    class Reader:
        def read(self, question, sources):
            return Grounded(evidence=evidence, answer=answer)

    result = respond('票价？', Reader(), lambda:[dict(quote='周一闭馆。')])
    assert result['status'] == 'insufficient' and not result['citations']


def test_default_configs_distinct(monkeypatch):
    from app.data_qa import select_config
    monkeypatch.setenv('FRAMEPILOT_DATA_ROUTE_MODEL','route-model')
    monkeypatch.setenv('FRAMEPILOT_DATA_ANSWER_MODEL','answer-model')
    route = select_config(None,'data_route',None)
    answer = select_config(None,'data_answer',None)
    assert route.model != answer.model and route.parameters.max_tokens < answer.parameters.max_tokens
    assert route.timeout_seconds < answer.timeout_seconds
