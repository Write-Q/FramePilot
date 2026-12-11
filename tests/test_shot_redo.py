from app.production.semantic_review import SemanticReviewService
from app.production.semantic_review_contracts import SemanticReviewRequest
from app.production.shot_redo import redo_prompt
from app.production.video_files import VideoFiles
from app.production.video_input import VideoPoll, VideoSubmission
from app.production.video_runtime import VideoRuntime
from tests.test_shot_media import Images, media
from tests.test_video_files import make_video
from tests.test_video_runtime import make_due


def test_redo_prompt_uses_specific_correction_and_ordered_reference_bindings():
    finding = {'expected': '钥匙留在左掌', 'observed': '镜头结束时角色换手'}
    neighbors = [{'side': 'before', 'shot_key': 'shot-1', 'state': '小禾把钥匙放在阿林左掌'},
                 {'side': 'after', 'shot_key': 'shot-3', 'state': '阿林左手带钥匙离开'}]
    result = redo_prompt('原镜头运动', finding, neighbors, ['本镜起幅', '场景、服装', '人物'], '保持推镜')
    for part in ('原镜头运动', '钥匙留在左掌', '小禾把钥匙放在阿林左掌', '阿林左手带钥匙离开',
                 '图1：本镜起幅', '图2：场景、服装', '图3：人物', '保持推镜'):
        assert part in result
    assert finding['observed'] not in result


def test_redo_uses_pinned_images_and_queues_both_review_pairs(media, tmp_path, monkeypatch):
    client, images, project, board, image_request, url = media
    content = board['content']
    shot = content['shots'][0]
    shot['state_end'] = '左掌接住钥匙'
    content['shots'].extend([shot | {'key': 'shot-2'}, shot | {'key': 'shot-3', 'state_start': '左手带钥匙离开'}])
    assert client.post(url + '/versions', json={'expected_version': 1, 'content': content}).status_code == 201
    assert client.post(url + '/confirm', json={'expected_version': 2}).status_code == 200
    profile = client.post('/api/production/model-profiles', json={'name': 'Video fixture', 'purpose': 'video',
        'adapter': 'test_video', 'model': 'fixture', 'base_url': 'http://test.invalid',
        'capabilities': {'first_frame': True}}).json()
    monkeypatch.setenv('ARK_VIDEO_REVIEW_MODEL', 'redo-fixture')
    monkeypatch.setenv('ARK_API_KEY', 'fake-key')
    monkeypatch.setenv('FRAMEPILOT_VIDEO_ROOT', str(tmp_path / 'videos'))
    calls = []

    class Generator:
        def submit(self, config, packet, first_frame):
            assert first_frame.startswith(b'\x89PNG')
            return VideoSubmission('fixture-video')

        def submit_referenced(self, config, packet, reference_images):
            calls.append((packet, reference_images))
            return VideoSubmission('fixture-redo')

        def poll(self, config, identity):
            return VideoPoll('succeeded', make_video(), 'video/mp4')

    runtime = VideoRuntime(images.store, adapters={'test_video': Generator()}, files=VideoFiles())
    client.app.state.video_adapters = runtime.adapters
    client.app.state.video_files = runtime.files
    request = {'expected_version': 2, 'profile': {'profile_id': profile['id'], 'version': 1}}
    frames, runs = [], []
    for index in range(1, 4):
        key = f'shot-{index}'
        image = images.create(project, board['id'], image_request.model_copy(update={
            'expected_version': 2, 'shot_key': key, 'idempotency_key': f'redo-fixture-image-{index}'}))
        assert images.run_once(adapter=Images())
        images.select(project, board['id'], image['id'], 2)
        frames.append(image['id'])
        video = runtime.create(project, board['id'], request | {'shot_key': key, 'idempotency_key': f'redo-fixture-video-{index}'})
        assert runtime.run_once()
        make_due(runtime, video['id'])
        assert runtime.run_once()
        runtime.select(project, board['id'], video['id'], 2)
        runs.append(video['id'])

    class Reviewer:
        def review(self, model, manifest, clips):
            if manifest['kind'] == 'single':
                return {'findings': [{'check': 'prop', 'verdict': 'deviation', 'expected': '钥匙始终在左手',
                    'observed': '换手', 'evidence': [{'run_id': runs[1], 'start_ms': 0, 'end_ms': 100}]}]}
            assert len(clips) == 2 and all(item['frames'] for item in clips)
            return {'findings': [{'check': 'prop', 'verdict': 'pass', 'expected': '钥匙在左手',
                'observed': '状态连续', 'evidence': []}]}

    reviews = SemanticReviewService(images.store, reviewer=Reviewer(), video_runtime=runtime)
    reviewed = reviews.create(project, board['id'], SemanticReviewRequest(kind='single', run_ids=[runs[1]],
        expected_version=2, idempotency_key='redo-fixture-original-review'))
    assert reviews.run_once()
    redo = request | {'shot_key': 'shot-2', 'idempotency_key': 'redo-fixture-submit-1', 'redo': {
        'review_id': reviewed['id'], 'original_run_id': runs[1], 'check': 'prop',
        'references': {'scene': frames[0], 'wardrobe': frames[2], 'character': frames[0]},
        'use_first_frame': False, 'direction': '保留服装'}}
    endpoint = url + '/video-runs'
    invalid = redo | {'redo': redo['redo'] | {'original_run_id': runs[0]}}
    assert client.post(endpoint, json=invalid).status_code == 409
    reply = client.post(endpoint, json=redo)
    assert reply.status_code == 201, reply.text
    new_id = reply.json()['id']
    assert client.post(endpoint, json=redo).json()['id'] == new_id
    assert runtime.run_once()
    assert len(calls) == 1 and len(calls[0][1]) == 2
    for part in ('钥匙始终在左手', '左掌接住钥匙', '左手带钥匙离开', '场景布局', '服装与配饰', '人物外观', '保留服装'):
        assert part in calls[0][0]['prompt']
    make_due(runtime, new_id)
    assert runtime.run_once() and not runtime.run_once()
    result = next(row for row in runtime.list(project, board['id'])['runs'] if row['id'] == new_id)
    assert result['status'] == 'succeeded' and not result['selected']
    assert {row['id'] for row in runtime.list(project, board['id'])['runs'] if row['selected']} == set(runs)
    queued = [row for row in reviews.list(project, board['id'])['reviews'] if row['status'] == 'queued']
    assert {tuple(row['run_ids']) for row in queued} == {(runs[0], new_id), (new_id, runs[2])}
    assert set(result['output']['redo_review_ids']) == {row['id'] for row in queued}
    assert reviews.run_once() and reviews.run_once() and not reviews.run_once()
    assert all(row['status'] == 'succeeded' for row in reviews.list(project, board['id'])['reviews'])

    pending = client.post(endpoint, json=redo | {'idempotency_key': 'redo-fixture-submit-2'}).json()
    monkeypatch.setenv('ARK_VIDEO_REVIEW_MODEL', 'different-model')
    assert runtime.run_once()
    cancelled = next(row for row in runtime.list(project, board['id'])['runs'] if row['id'] == pending['id'])
    assert cancelled['status'] == 'failed' and cancelled['error_code'] == 'source_changed'
    assert len(calls) == 1 and not reviews.run_once()

    monkeypatch.setenv('ARK_VIDEO_REVIEW_MODEL', 'redo-fixture')
    pending = client.post(endpoint, json=redo | {'idempotency_key': 'redo-fixture-submit-3'}).json()
    alternate = images.create(project, board['id'], image_request.model_copy(update={
        'expected_version': 2, 'shot_key': 'shot-1', 'idempotency_key': 'redo-fixture-alternate-image'}))
    assert images.run_once(adapter=Images())
    read_image = runtime._read_image

    def change_reference(disk_image, adapter):
        data = read_image(disk_image, adapter)
        images.select(project, board['id'], alternate['id'], 2)
        return data

    monkeypatch.setattr(runtime, '_read_image', change_reference)
    assert runtime.run_once()
    cancelled = next(row for row in runtime.list(project, board['id'])['runs'] if row['id'] == pending['id'])
    assert cancelled['status'] == 'failed' and cancelled['error_code'] == 'source_changed'
    assert len(calls) == 1

    monkeypatch.setattr(runtime, '_read_image', read_image)
    images.select(project, board['id'], frames[0], 2)

    def spare(shot_key):
        run = runtime.create(project, board['id'], request | {
            'shot_key': shot_key, 'idempotency_key': f'redo-fixture-spare-{shot_key}'})
        assert runtime.run_once()
        make_due(runtime, run['id'])
        assert runtime.run_once()
        return run['id']

    spare_left, spare_right = spare('shot-1'), spare('shot-3')
    pending = client.post(endpoint, json=redo | {'idempotency_key': 'redo-fixture-submit-4'}).json()
    assert runtime.run_once()
    runtime.select(project, board['id'], spare_right, 2)
    make_due(runtime, pending['id'])
    assert runtime.run_once()
    result = next(row for row in runtime.list(project, board['id'])['runs'] if row['id'] == pending['id'])
    assert 'shot-3' in result['output']['redo_review_error']
    queued = [row for row in reviews.list(project, board['id'])['reviews'] if row['status'] == 'queued']
    assert [row['run_ids'] for row in queued] == [[runs[0], pending['id']]]

    from app.production import semantic_review
    sample = semantic_review.sample_video

    def sample_then_reselect(*args, **kwargs):
        result = sample(*args, **kwargs)
        runtime.select(project, board['id'], spare_left, 2)
        return result

    class NoReview:
        def review(self, *args):
            raise AssertionError('不得审核已经换掉的相邻候选')

    monkeypatch.setattr(semantic_review, 'sample_video', sample_then_reselect)
    reviews.reviewer = NoReview()
    assert reviews.run_once() and not reviews.run_once()
    expired = next(row for row in reviews.list(project, board['id'])['reviews'] if row['id'] == queued[0]['id'])
    assert expired['status'] == 'failed'
