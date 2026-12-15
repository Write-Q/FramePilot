"""两镜头并发选用回归：真实两镜四候选、H.264/AAC 测试片、FastAPI、Edge。

复核 R3.1 时发现：第一镜回读较晚返回会覆盖第二镜的已选状态。本用例按真实 GET 乱序验证，
不依赖整页禁用或手动刷新通过；并覆盖交换顺序、重新打开的同步弹窗、剪辑选片、核对失败只读恢复。
"""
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
from tests.test_shot_media import Images, media  # noqa: F401 - pytest fixture
from tests.test_story import FakeModel
from tests.test_video_runtime import Adapter, make_due


def test_video_parallel_adoption_browser(media, tmp_path, monkeypatch):  # noqa: F811
    from tests.test_production_contracts import board_content, model_config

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

    # 两镜各自需要一张已选首帧；第二镜用独立请求与幂等键。
    image = images.create(project, board_id, image_request)
    images.run_once(adapter=Images())
    images.select(project, board_id, image['id'], 1)
    second_request = image_request.model_copy(update=dict(shot_key='shot-2', idempotency_key='image-request-key-shot-2'))
    second_image = images.create(project, board_id, second_request)
    images.run_once(adapter=Images())
    images.select(project, board_id, second_image['id'], 1)

    monkeypatch.setenv('FRAMEPILOT_VIDEO_ROOT', str(tmp_path / 'videos'))
    adapter = Adapter()
    runtime = VideoRuntime(images.store, adapters={'test_video': adapter}, files=VideoFiles())
    profile = client.post('/api/production/model-profiles', json=model_config() | {
        'purpose': 'video', 'adapter': 'test_video', 'capabilities': {'first_frame': True, 'max_duration_ms': 10000}}).json()
    ffmpeg = get_ffmpeg_exe()
    for index in (1, 2, 3, 4):
        out = tmp_path / f'parallel-{index}s.mp4'
        subprocess.run([str(ffmpeg), '-loglevel', 'error',
                        '-f', 'lavfi', '-i', f'testsrc2=size=320x180:rate=25:duration={index}',
                        '-f', 'lavfi', '-i', f'sine=frequency={300 * index}:duration={index}',
                        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', str(out)], check=True)
        request = VideoRequest(expected_version=1, shot_key='shot-2' if index >= 3 else 'shot-1',
                               profile={'profile_id': profile['id'], 'version': 1},
                               idempotency_key=f'parallel-video-key-{index:04d}')
        run = runtime.create(project, board_id, request)
        runtime.run_once()
        make_due(runtime, run['id'])
        adapter.result = VideoPoll('succeeded', out.read_bytes(), 'video/mp4')
        runtime.run_once()
    runs = runtime.list(project, board_id)['runs']
    assert len(runs) == 4 and all(run['status'] == 'succeeded' and run['applicable'] and not run['selected'] for run in runs)
    assert sorted(run['shot_key'] for run in runs) == ['shot-1', 'shot-1', 'shot-2', 'shot-2']
    for run in runs:
        assert client.get(run['media_url'], headers={'Range': 'bytes=0-31'}).status_code == 206

    app = create_app(database_url=runtime.store.engine.url.render_as_string(hide_password=False), provider=FakeModel())
    listener = socket.socket()
    listener.bind(('127.0.0.1', 0))
    port = listener.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(app, host='127.0.0.1', log_level='error', timeout_graceful_shutdown=2))
    thread = Thread(target=lambda: server.run(sockets=[listener]), daemon=True)
    thread.start()
    try:
        deadline = time.monotonic() + 15
        while not server.started:
            if not thread.is_alive() or time.monotonic() >= deadline:
                pytest.fail('两镜头并发测试服务启动失败')
            time.sleep(.05)
        result = subprocess.run([node, 'tests/video-parallel-playback.cjs', f'http://127.0.0.1:{port}', project, board_id],
            cwd=Path(__file__).resolve().parents[1],
            env=dict(os.environ, FRAMEPILOT_CHROME=os.environ.get('FRAMEPILOT_CHROME', ''),
                     FRAMEPILOT_EVIDENCE_DIR=os.environ.get('FRAMEPILOT_EVIDENCE_DIR') or str(tmp_path / 'evidence')),
            capture_output=True, encoding='utf-8', errors='replace', timeout=180)
        assert result.returncode == 0, result.stdout + result.stderr
        final = runtime.list(project, board_id)
        assert len(final['selections']) == 2 and len(final['runs']) == 4, '两镜各保留一个当前选用，未新增视频任务'
        selected = {run['shot_key'] for run in final['runs'] if run['selected']}
        assert selected == {'shot-1', 'shot-2'}
    finally:
        server.should_exit = True
        thread.join(timeout=10)
        if thread.is_alive():
            server.force_exit = True
            thread.join(timeout=5)
        listener.close()
        assert not thread.is_alive()
