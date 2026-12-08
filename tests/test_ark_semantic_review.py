import json

import httpx
import pytest

from app.production.chat import PlannerError


@pytest.fixture(autouse=True)
def ark_key(monkeypatch):
    monkeypatch.setenv('ARK_API_KEY', 'fixture-key')


@pytest.mark.parametrize('kind,media,expected_type', [
    ('single', [{'mime': 'video/mp4', 'data': b'clip'}], 'input_video'),
    ('adjacent', [{'frames': [{'at_ms': 800, 'data': b'tail'}]},
                  {'frames': [{'at_ms': 0, 'data': b'head'}]}], 'input_image'),
])
def test_ark_review_uses_structured_visual_inputs(kind, media, expected_type):
    from app.production.ark_semantic_review import ArkSemanticReviewer

    ids = ['left'] if kind == 'single' else ['left', 'right']
    manifest = {'kind': kind, 'videos': [{'id': run, 'duration_ms': 1000} for run in ids],
                'shots': [{'key': run, 'action': '交接钥匙'} for run in ids]}
    report = {'findings': [{'check': 'prop', 'verdict': 'insufficient_evidence',
                           'expected': '钥匙交接', 'observed': '被挡住', 'evidence': []}]}

    def respond(request):
        assert request.url.path.endswith('/api/v3/responses')
        assert request.headers['Authorization'] == 'Bearer fixture-key'
        body = json.loads(request.content)
        assert body['model'] == 'vision-explicit'
        assert body['store'] is False
        flat = [part for message in body['input'] for part in message['content']]
        assert [part['type'] for part in flat].count(expected_type) == len(media)
        assert '800' in str(flat) if kind == 'adjacent' else 'input_image' not in str(flat)
        output = [{'type': 'message', 'content': [{'type': 'output_text', 'text': json.dumps(report)}]}]
        return httpx.Response(200, json={'status': 'completed', 'output': output})

    with httpx.Client(transport=httpx.MockTransport(respond)) as client:
        assert ArkSemanticReviewer(client=client).review('vision-explicit', manifest, media) == report


def test_review_timeout_does_not_retry_or_echo_provider_data():
    from app.production.ark_semantic_review import ArkSemanticReviewer

    attempts = []

    def timeout(request):
        attempts.append(request)
        raise httpx.ReadTimeout('provider-private-data', request=request)

    with httpx.Client(transport=httpx.MockTransport(timeout)) as client:
        with pytest.raises(PlannerError) as error:
            ArkSemanticReviewer(client=client).review('vision-explicit',
                {'kind': 'single', 'videos': [{'id': 'run', 'duration_ms': 800}], 'shots': [{'key': 's'}]},
                [{'mime': 'video/mp4', 'data': b'clip'}])
    assert len(attempts) == 1 and error.value.code == 'outcome_unknown'
    assert 'provider-private-data' not in str(error.value)
