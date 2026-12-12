import pytest
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from app.production.video_batch import BatchRequest
from app.production.video_files import VideoFiles
from app.production.video_input import VideoPoll, VideoSubmission
from app.production.video_runtime import VideoRuntime
from tests.test_shot_media import Images, media
from tests.test_video_files import make_video
from tests.test_video_runtime import make_due


def test_batch_requires_distinct_shot_keys():
    from pydantic import ValidationError
    data = {'expected_version': 1, 'scene_key': 'scene-1', 'shot_keys': ['shot-1', 'shot-2'],
            'profile': {'profile_id': 'test', 'version': 1}, 'idempotency_key': 'batch-test-idempotency'}
    assert BatchRequest.model_validate(data).shot_keys == ['shot-1', 'shot-2']
    for keys in ([], ['shot-1', 'shot-1'], ['shot-1', '../invalid']):
        with pytest.raises(ValidationError):
            BatchRequest.model_validate(data | {'shot_keys': keys})


def test_scene_batch_atomic_parallel_retry_and_ordered_rough_cut(media, tmp_path, monkeypatch):
    client, images, project, board, image_request, url = media
    content = board['content']
    original = content['shots'][0]
    content['shots'].extend([original | {'key': 'shot-2'}, original | {'key': 'shot-3'}])
    content['aspect_ratio'] = '9:16'
    assert client.post(url + '/versions', json={'expected_version': 1, 'content': content}).status_code == 201
    assert client.post(url + '/confirm', json={'expected_version': 2}).status_code == 200
    config = {'name': 'Video fixture', 'purpose': 'video', 'adapter': 'test_video', 'model': 'fixture',
        'base_url': 'http://test.invalid', 'capabilities': {'first_frame': True}}
    profile = client.post('/api/production/model-profiles', json=config).json()
    monkeypatch.setenv('FRAMEPILOT_VIDEO_ROOT', str(tmp_path / 'videos'))
    barrier = Barrier(2)
    submissions, failures = [], {'shot-2'}

    class Provider:
        def submit(self, config, packet, first_frame):
            key = packet['manifest']['shot_key']
            submissions.append(key)
            if len(submissions) <= 2:
                barrier.wait(timeout=10)
            return VideoSubmission(key)

        def poll(self, config, external_id):
            if external_id in failures:
                return VideoPoll('failed')
            return VideoPoll('succeeded', make_video(), 'video/mp4')

    runtime = VideoRuntime(images.store, adapters={'test_video': Provider()}, files=VideoFiles())
    client.app.state.video_adapters = runtime.adapters
    client.app.state.video_files = runtime.files
    endpoint = url + '/video-batches'
    body = {'expected_version': 2, 'scene_key': original['scene_key'], 'shot_keys': ['shot-2', 'shot-1'],
        'profile': {'profile_id': profile['id'], 'version': 1}, 'idempotency_key': 'fixture-batch-scene'}

    def approve_first_frame(key):
        created = images.create(project, board['id'], image_request.model_copy(update={
            'expected_version': 2, 'shot_key': key, 'idempotency_key': f'fixture-batch-first-{key}'}))
        assert images.run_once(adapter=Images())
        images.select(project, board['id'], created['id'], 2)

    approve_first_frame('shot-1')
    incomplete = client.post(endpoint, json=body)
    assert incomplete.status_code == 409 and 'shot-2' in incomplete.json()['detail']
    assert runtime.list(project, board['id'])['runs'] == []
    approve_first_frame('shot-2')
    with ThreadPoolExecutor(max_workers=2) as pool:
        first_submit = pool.submit(client.post, endpoint, json=body)
        replay_submit = pool.submit(client.post, endpoint, json=body | {'shot_keys': list(reversed(body['shot_keys']))})
        reply, repeated = first_submit.result(timeout=15), replay_submit.result(timeout=15)
    assert reply.status_code == 201, reply.text
    batch = reply.json()
    assert [item['shot_key'] for item in batch['shots']] == ['shot-1', 'shot-2']
    assert repeated.status_code == 201 and repeated.json()['id'] == batch['id']
    assert len(runtime.list(project, board['id'])['runs']) == 2
    assert client.post(endpoint, json=body | {'shot_keys': ['shot-1']}).status_code == 409

    with ThreadPoolExecutor(max_workers=2) as pool:
        work = [pool.submit(runtime.run_once) for _ in range(2)]
        assert all(job.result(timeout=15) for job in work)
    assert sorted(submissions) == ['shot-1', 'shot-2']
    for item in batch['shots']:
        make_due(runtime, item['id'])
        assert runtime.run_once()
    summary = client.get(endpoint).json()['batches'][0]
    assert [item['status'] for item in summary['shots']] == ['succeeded', 'failed']
    first, failed = summary['shots']
    assert client.get(url + '/editing', params={'batch': batch['id']}).status_code == 409
    retry_endpoint = f"{endpoint}/{batch['id']}/{failed['id']}/retry"
    intent = {'idempotency_key': 'fixture-retry-single'}
    response = client.post(retry_endpoint, json=intent)
    assert response.status_code == 201, response.text
    retry = response.json()['shots'][1]
    assert retry['id'] != failed['id'] and retry['attempt'] == 2
    assert client.post(retry_endpoint, json=intent).json()['shots'][1]['id'] == retry['id']
    assert client.post(retry_endpoint, json={'idempotency_key': 'fixture-retry-duplicate'}).status_code == 409
    failures.clear()
    assert runtime.run_once()
    make_due(runtime, retry['id'])
    assert runtime.run_once() and not runtime.run_once()
    assert sorted(submissions) == ['shot-1', 'shot-2', 'shot-2']
    assert client.post(f"{url}/video-runs/{retry['id']}/select", json={'expected_version': 2}).status_code == 200
    assert client.post(f"{url}/video-runs/{first['id']}/select", json={'expected_version': 2}).status_code == 200
    details = client.get(url + '/editing', params={'batch': batch['id']}).json()
    assert details['timeline'] is None
    rough = details['rough_cut']
    assert rough['preset'] == 'portrait' and [clip['run_id'] for clip in rough['clips']] == [first['id'], retry['id']]
    saved = client.post(url + '/editing/timeline', json={'expected_version': 0, 'source_version': 2, 'content': rough})
    assert saved.status_code == 201, saved.text
