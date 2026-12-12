"""Real PG and production state transitions, with external generation replaced."""
import json

from fastapi.testclient import TestClient

from app.data_embedding import DataSettings
from app.main import create_app
from app.production.media_contracts import CreateMediaRun
from app.production.media_io import MediaFiles
from app.production.media_service import MediaService
from app.production.video_input import VideoPoll
from app.production.video_runtime import VideoRuntime, VideoRequest
from app.production.video_files import VideoFiles
from tests.test_production import confirmed_project
from tests.test_production_contracts import model_config, board_content
from tests.test_shot_media import Images
from tests.test_story import FakeModel
from tests.test_storyboard_generation import Planner
from tests.test_video_files import make_video
from tests.test_video_runtime import Adapter, make_due


def test_qa_to_video(database_url, tmp_path, monkeypatch):
    monkeypatch.setenv('DEEPSEEK_API_KEY','test-only')
    monkeypatch.setenv('FRAMEPILOT_DATA_ANSWER_KEY_ENV','DEEPSEEK_API_KEY')
    monkeypatch.setenv('FRAMEPILOT_VIDEO_ROOT', str(tmp_path/'videos'))
    monkeypatch.setenv('FRAMEPILOT_MEDIA_ROOT', str(tmp_path/'media'))
    content = board_content()
    content['shots'][0].update(frame_prompts={'first':'小禾握钥匙，阿林空手'},
                               video_prompt='小禾将钥匙递给阿林，阿林接住，缓慢推进')
    planner = Planner(content)
    qa = Planner(dict(evidence=[1], answer='钥匙是铜制的。'))
    app = create_app(database_url=database_url, provider=FakeModel(), storyboard_provider=planner,
                     data_planner=qa, data_settings=DataSettings(model='hash'))
    with TestClient(app) as client:
        project = confirmed_project(client)
        other = confirmed_project(client)
        root = '/api/projects/'+project+'/data'
        prod = '/api/production/projects/'+project

        def profile(purpose, adapter='openai_chat'):
            cfg = model_config() | dict(purpose=purpose, adapter=adapter)
            if purpose == 'video':
                cfg['capabilities'] = dict(first_frame=True, max_duration_ms=10000)
            result = client.post('/api/production/model-profiles', json=cfg).json()
            return dict(profile_id=result['id'],version=1)

        doc = dict(title='道具',body='钥匙是铜制的。')
        vid = client.post(root+'/sources',json=doc).json()['version_id']
        answer = client.post(root+'/ask', json=dict(query='钥匙',mode='bm25')).json()
        hit, = answer['citations']
        assert hit['version_id'] == vid
        path = '/pins/'+vid+'/1'
        payload = dict(profile=profile('text'),source_version=1,target_shots=1,
                       idempotency_key='storyboard-data-0001',data_refs=[dict(version_id=vid,ordinal=1)])
        endpoint = prod+'/storyboard-runs'
        assert client.post(endpoint,json=payload).status_code == 409
        assert client.put('/api/projects/'+other+'/data'+path).status_code == 404
        assert len(client.put(root+path).json()) == len(client.put(root+path).json()) == 1
        assert client.get('/api/projects/'+other+'/data/pins').json() == []
        assert client.post(endpoint.replace(project,other),json=payload).status_code == 409
        assert not planner.calls
        run = client.post(endpoint,json=payload).json()
        assert run['status'] == 'succeeded',run
        frozen = run['manifest']['project_evidence']
        assert frozen[0]['quote'] == doc['body']
        assert json.loads(planner.calls[0][1][1]['content'])['project_evidence'] == frozen
        client.post(root+'/sources',json=dict(doc,body='新版为铁制。'))
        assert not client.get(root+'/pins').json()[0]['current']
        assert client.put(root+path).status_code == 409
        assert client.post(endpoint,json=dict(payload,idempotency_key='storyboard-data-0002')).status_code == 409
        assert client.delete(root+path).json() == []
        assert client.post(endpoint,json=payload).json()['manifest']['project_evidence'] == frozen
        assert len(planner.calls)==1
        board = run['board']['id']
        url = prod+'/storyboards/'+board
        assert client.post(url+'/confirm',json={'expected_version':1}).status_code == 200
        media = MediaService(app.state.production,files=MediaFiles(tmp_path/'media'))
        img = media.create(project,board,CreateMediaRun(expected_version=1, shot_key='shot-1',
            frame_role='first', profile=profile('image','openai_images'),
            idempotency_key='first-frame-data-0001',size='1536x864'))
        assert media.run_once(adapter=Images())
        media.select(project, board, img['id'], 1)
        adapter = Adapter()
        adapter.result = VideoPoll('succeeded',make_video(),'video/mp4')
        runtime = VideoRuntime(media.store,adapters={'test_video':adapter},files=VideoFiles())
        video = runtime.create(project,board,VideoRequest(expected_version=1,shot_key='shot-1',
            profile=profile('video','test_video'),idempotency_key='video-data-0000001'))
        assert runtime.run_once()
        make_due(runtime,video['id'])
        assert runtime.run_once()
        assert runtime.list(project,board)['runs'][0]['status']=='succeeded'


def test_integrated_workers_empty_queues(database_url, monkeypatch):
    import sys
    from scripts import start_data

    def test_db(*, worker):
        assert worker
        monkeypatch.setenv('DATABASE_URL', database_url)

    monkeypatch.setattr(start_data, 'start_database', test_db)
    for kind in ('media', 'video', 'semantic_review', 'editing'):
        monkeypatch.setattr(sys, 'argv', ['start_data', '--worker', kind, '--once'])
        start_data.main()
