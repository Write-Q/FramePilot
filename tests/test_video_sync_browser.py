"""同镜头双候选同步审片：真实 H.264/AAC 1s+2s 视频、真实 FastAPI、Edge。"""
from copy import deepcopy
import os
from pathlib import Path
import shutil
import socket
import subprocess
from threading import Thread
import time

import pytest
import uvicorn
from imageio_ffmpeg import get_ffmpeg_exe

from app.main import create_app
from app.production.video_files import VideoFiles
from app.production.video_input import VideoPoll
from app.production.video_runtime import VideoRuntime, VideoRequest
from tests.test_production_contracts import board_content, model_config
from tests.test_shot_media import Images, media  # noqa: F401 - pytest fixture
from tests.test_story import FakeModel
from tests.test_video_runtime import Adapter, make_due


def test_video_sync_review_browser(media, tmp_path, monkeypatch):  # noqa: F811
    node = shutil.which('node')
    if not node or subprocess.run([node, '-e', "require.resolve('playwright')"], capture_output=True).returncode:
        pytest.skip('需要 Node.js 和已安装的 Playwright')
    client, images, project, _board, image_request, _url = media
    content = board_content()
    content['shots'][0]['frame_prompts'] = {'first': '小禾握钥匙，阿林空手'}
    content['shots'][0]['video_prompt'] = '小禾将钥匙递给阿林，阿林接住，缓慢推进'
    second = deepcopy(content['shots'][0])
    second.update(key='shot-2', source_quote='钥匙交给阿林', purpose='第二镜：交接特写', action='两人的手停在半空',
                  duration_ms=3000, shot_size='近景', frame_prompts={'first': '钥匙换手特写'}, video_prompt='钥匙换手特写')
    content['shots'].append(second)
    base = f'/api/production/projects/{project}/storyboards'
    board = client.post(base, json={'source_version': 1, 'content': content}).json()
    board_id = board['id']
    assert client.post(f'{base}/{board_id}/confirm', json={'expected_version': 1}).status_code == 200
    # 另一个真实项目/方案：用于“采用请求未结算时切项目，不污染新项目”的浏览器验证。
    other_story = client.get(f'/api/projects/{project}').json()['state']['draft']
    other_created = client.post('/api/projects', json={'story': other_story})
    assert other_created.status_code == 201, other_created.text
    other_project_obj = other_created.json()
    other_project = other_project_obj['id']
    other_confirmed = client.post(f'/api/projects/{other_project}/resume', json={
        'action': 'confirm', 'version': 1, 'interrupt_id': other_project_obj['interrupt']['id']})
    assert other_confirmed.status_code == 200, other_confirmed.text
    other_base = f'/api/production/projects/{other_project}/storyboards'
    other_response = client.post(other_base, json={'source_version': 1, 'content': content})
    assert other_response.status_code in (200, 201), other_response.text
    other_board = other_response.json()
    assert client.post(f"{other_base}/{other_board['id']}/confirm", json={'expected_version': 1}).status_code == 200
    image = images.create(project, board_id, image_request)
    images.run_once(adapter=Images())
    images.select(project, board_id, image['id'], 1)

    monkeypatch.setenv('FRAMEPILOT_VIDEO_ROOT', str(tmp_path / 'videos'))
    adapter = Adapter()
    runtime = VideoRuntime(images.store, adapters={'test_video': adapter}, files=VideoFiles())
    profile = client.post('/api/production/model-profiles', json=model_config() | {
        'purpose': 'video', 'adapter': 'test_video', 'capabilities': {'first_frame': True, 'max_duration_ms': 10000}}).json()
    ffmpeg = get_ffmpeg_exe()
    for index in (1, 2):
        out = tmp_path / f'sync-{index}s.mp4'
        subprocess.run([str(ffmpeg), '-loglevel', 'error',
                        '-f', 'lavfi', '-i', f'testsrc2=size=320x180:rate=25:duration={index}',
                        '-f', 'lavfi', '-i', f'sine=frequency={330 * index}:duration={index}',
                        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', str(out)], check=True)
        request = VideoRequest(expected_version=1, shot_key='shot-1',
                               profile={'profile_id': profile['id'], 'version': 1},
                               idempotency_key=f'sync-video-key-{index:04d}')
        run = runtime.create(project, board_id, request)
        runtime.run_once()
        make_due(runtime, run['id'])
        adapter.result = VideoPoll('succeeded', out.read_bytes(), 'video/mp4')
        runtime.run_once()
    runs = runtime.list(project, board_id)['runs']
    assert len(runs) == 2 and all(run['status'] == 'succeeded' and run['applicable'] and not run['selected'] for run in runs)
    for run in runs:
        assert client.get(run['media_url'], headers={'Range': 'bytes=0-31'}).status_code == 206

    app = create_app(database_url=runtime.store.engine.url.render_as_string(hide_password=False), provider=FakeModel())
    listener = socket.socket()
    listener.bind(('127.0.0.1', 0))
    port = listener.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(app, host='127.0.0.1', log_level='error'))
    thread = Thread(target=lambda: server.run(sockets=[listener]), daemon=True)
    thread.start()
    try:
        deadline = time.monotonic() + 15
        while not server.started:
            if not thread.is_alive() or time.monotonic() >= deadline:
                pytest.fail('同步审片测试服务启动失败')
            time.sleep(.05)
        result = subprocess.run([node, 'tests/video-sync-playback.cjs', f'http://127.0.0.1:{port}', project, board_id, other_project, other_board['id']],
            cwd=Path(__file__).resolve().parents[1],
            env=dict(os.environ, FRAMEPILOT_CHROME=os.environ.get('FRAMEPILOT_CHROME', ''),
                     FRAMEPILOT_EVIDENCE_DIR=os.environ.get('FRAMEPILOT_EVIDENCE_DIR') or str(tmp_path / 'evidence')),
            capture_output=True, encoding='utf-8', errors='replace', timeout=180)
        assert result.returncode == 0, result.stdout + result.stderr
        final = runtime.list(project, board_id)
        assert len(final['selections']) == 1, '服务器只保留一个当前选用'
    finally:
        server.should_exit = True
        thread.join(timeout=15)
        listener.close()
        assert not thread.is_alive()
