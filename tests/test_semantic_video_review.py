import pytest
from pydantic import ValidationError

from tests.test_shot_media import media
from tests.test_video_inspections import inspection
from tests.test_video_runtime import video


def test_request_rejects_duplicate_or_extra_candidates():
    from app.production.semantic_review_contracts import SemanticReviewRequest

    request = {'kind': 'adjacent', 'run_ids': ['a', 'b'], 'expected_version': 1,
               'idempotency_key': 'semantic-review-01'}
    assert SemanticReviewRequest.model_validate(request).run_ids == ['a', 'b']
    for overrides in ({'run_ids': ['a', 'a']}, {'kind': 'single'}, {'expected_version': True}):
        with pytest.raises(ValidationError):
            SemanticReviewRequest.model_validate(request | overrides)


def test_deviation_requires_evidence_from_a_real_candidate_in_range():
    from app.production.semantic_review_contracts import validate_findings

    evidence = {'run_id': 'left', 'start_ms': 0, 'end_ms': 300}
    item = {'check': 'prop', 'verdict': 'deviation', 'expected': '左手', 'observed': '右手',
            'evidence': [evidence]}
    assert validate_findings({'findings': [item]}, {'left': 300})[0]['evidence'] == [evidence]
    for invalid in ([], [evidence | {'run_id': 'foreign'}], [evidence | {'end_ms': 301}]):
        with pytest.raises(ValueError):
            validate_findings({'findings': [item | {'evidence': invalid}]}, {'left': 300})
    with pytest.raises(ValueError):
        validate_findings({'findings': [item]}, {'left': 300}, sampled_times={'left': {100, 200}})


def test_pair_sampling_keeps_each_video_clock():
    from app.production.video_sampling import sample_video
    from tests.test_video_files import make_video

    data = make_video()
    head = sample_video(data, 'video/mp4', 4, window='head', window_ms=500)
    tail = sample_video(data, 'video/mp4', 4, window='tail', window_ms=500)
    assert len(head) == len(tail) == 4
    assert head[0]['at_ms'] == 0
    assert 500 <= tail[0]['at_ms'] <= tail[-1]['at_ms'] < 1000


def test_semantic_queue_keeps_one_intent_and_saves_evidence(inspection, monkeypatch):
    from app.production.semantic_review import SemanticReviewService

    class Reviewer:
        def __init__(self):
            self.calls = 0

        def review(self, model, manifest, media):
            self.calls += 1
            assert model == 'vision-fixture' and len(media) == 1 and media[0]['data']
            return {'findings': [{'check': 'action', 'verdict': 'deviation', 'expected': '接住钥匙',
                'observed': '看见钥匙落下', 'evidence': [{'run_id': run, 'start_ms': 100, 'end_ms': 200}]}]}

    client, _, runtime, project, board, run, url = inspection
    monkeypatch.setenv('ARK_VIDEO_REVIEW_MODEL', 'vision-fixture')
    monkeypatch.setenv('ARK_API_KEY', 'test-only')
    endpoint = url + '/semantic-reviews'
    request = {'kind': 'single', 'run_ids': [run], 'expected_version': 1, 'idempotency_key': 'semantic-review-01'}
    first = client.post(endpoint, json=request)
    assert first.status_code == 201, first.text
    assert first.json()['status'] == 'queued'
    assert client.post(endpoint, json=request).json()['id'] == first.json()['id']
    assert client.post(endpoint, json=request | {'idempotency_key': 'semantic-review-02'}).json()['id'] == first.json()['id']
    reviewer = Reviewer()
    service = SemanticReviewService(runtime.store, reviewer=reviewer)
    assert service.run_once() and not service.run_once()
    report = client.get(endpoint).json()['reviews'][0]
    assert report['status'] == 'succeeded' and report['findings'][0]['evidence'][0]['start_ms'] == 100
    assert reviewer.calls == 1 and not runtime.list(project, board['id'])['runs'][0]['selected']


def test_a_second_worker_cannot_repeat_an_uncertain_call(inspection, monkeypatch):
    from app.production.chat import PlannerError
    from app.production.semantic_review import SemanticReviewService

    client, _, runtime, _, _, run, url = inspection
    monkeypatch.setenv('ARK_VIDEO_REVIEW_MODEL', 'vision-fixture')
    monkeypatch.setenv('ARK_API_KEY', 'test-only')
    endpoint = url + '/semantic-reviews'
    request = {'kind': 'single', 'run_ids': [run], 'expected_version': 1, 'idempotency_key': 'semantic-timeout-01'}
    original = client.post(endpoint, json=request).json()

    class Timeout:
        def review(self, *args):
            assert not SemanticReviewService(runtime.store, reviewer=self).run_once()
            raise PlannerError('provider debug data', 'outcome_unknown')

    assert SemanticReviewService(runtime.store, reviewer=Timeout()).run_once()
    report = client.post(endpoint, json=request).json()
    assert (report['id'], report['status']) == (original['id'], 'unknown')
    assert 'provider debug data' not in report['error']
    assert not SemanticReviewService(runtime.store, reviewer=Timeout()).run_once()


def test_adjacent_review_uses_fixed_pair_and_original_timestamps(media, tmp_path, monkeypatch):
    from app.production.semantic_review import SemanticReviewService
    from app.production.video_files import VideoFiles
    from app.production.video_input import VideoPoll, VideoSubmission
    from app.production.video_runtime import VideoRuntime
    from tests.test_shot_media import Images
    from tests.test_video_files import make_video

    class Generator:
        def submit(self, config, packet, first_frame):
            return VideoSubmission('mock-generation')

        def poll(self, config, external_id):
            return VideoPoll('succeeded', make_video(), 'video/mp4')

    client, images, project, board, image_request, url = media
    content = board['content']
    content['shots'].extend(content['shots'][0] | {'key': f'shot-{i}'} for i in (2, 3))
    assert client.post(url + '/versions', json={'expected_version': 1, 'content': content}).status_code == 201
    assert client.post(url + '/confirm', json={'expected_version': 2}).status_code == 200
    config = {'name': 'fixture', 'purpose': 'video', 'adapter': 'test_video', 'base_url': 'http://test.invalid',
              'model': 'fixture', 'capabilities': {'first_frame': True, 'max_duration_ms': 10000}}
    result = client.post('/api/production/model-profiles', json=config)
    assert result.status_code == 201, result.text
    profile = result.json()
    monkeypatch.setenv('FRAMEPILOT_VIDEO_ROOT', str(tmp_path / 'videos'))
    runtime = VideoRuntime(images.store, adapters={'test_video': Generator()}, files=VideoFiles())
    from tests.test_video_runtime import make_due
    runs = []
    for i in range(1, 4):
        shot = f'shot-{i}'
        image = images.create(project, board['id'], image_request.model_copy(update={
            'expected_version': 2, 'shot_key': shot, 'idempotency_key': f'pair-image-intent-{i}'}))
        images.run_once(adapter=Images())
        images.select(project, board['id'], image['id'], 2)
        run = runtime.create(project, board['id'], {'expected_version': 2, 'shot_key': shot,
            'profile': {'profile_id': profile['id'], 'version': 1}, 'idempotency_key': f'pair-video-intent-{i}'})
        assert runtime.run_once()
        make_due(runtime, run['id'])
        assert runtime.run_once()
        runs.append(run['id'])

    class Reviewer:
        def review(self, model, manifest, evidence):
            assert manifest['videos'][0]['shot_key'] == 'shot-2'
            assert len(evidence) == 2 and all(item['frames'] for item in evidence)
            samples = [item['frames'][0]['at_ms'] for item in evidence]
            return {'findings': [{'check': 'prop', 'verdict': 'deviation', 'expected': '左手', 'observed': '换到右手',
                'evidence': [{'run_id': run, 'start_ms': at, 'end_ms': at} for run, at in zip(runs[1:], samples)]}]}

    monkeypatch.setenv('ARK_VIDEO_REVIEW_MODEL', 'vision-fixture')
    monkeypatch.setenv('ARK_API_KEY', 'test-only')
    endpoint = url + '/semantic-reviews'
    request = {'kind': 'adjacent', 'run_ids': runs[1:], 'expected_version': 2, 'idempotency_key': 'review-pair-intent-1'}
    assert client.post(endpoint, json=request | {'run_ids': [runs[2], runs[1]]}).status_code == 409
    assert client.post(endpoint, json=request | {'run_ids': [runs[0], runs[2]]}).status_code == 409
    assert client.post(endpoint, json=request).status_code == 201
    assert SemanticReviewService(images.store, reviewer=Reviewer()).run_once()
    report = client.get(endpoint).json()['reviews'][0]
    assert report['status'] == 'succeeded'
    assert [item['run_id'] for item in report['findings'][0]['evidence']] == runs[1:]
    from app.production import semantic_review
    sample = semantic_review.sample_video
    changed = False

    def sample_after_edit(*args, **kwargs):
        nonlocal changed
        if not changed:
            changed = True
            assert client.post(url + '/versions', json={'expected_version': 2, 'content': content}).status_code == 201
        return sample(*args, **kwargs)

    class MustNotCall:
        def review(self, *args):
            pytest.fail('source changed during sampling but the provider was called')

    monkeypatch.setattr(semantic_review, 'sample_video', sample_after_edit)
    assert client.post(endpoint, json=request | {'idempotency_key': 'review-pair-intent-2'}).status_code == 201
    assert SemanticReviewService(images.store, reviewer=MustNotCall()).run_once()
    history = client.get(endpoint).json()['reviews']
    assert [item['status'] for item in history] == ['failed', 'succeeded']
    assert not any(item['applicable'] for item in history)
