"""Browser, real API and temporary PostgreSQL; the vision reviewer is synthetic."""
import os
from pathlib import Path
import shutil
import socket
import subprocess
from threading import Event, Thread
import time

import pytest
import uvicorn

from app.main import create_app
from app.production.semantic_review import SemanticReviewService
from tests.test_shot_media import media
from tests.test_story import FakeModel
from tests.test_video_inspections import inspection
from tests.test_video_runtime import video


def test_semantic_review_browser_queues_and_seeks_real_candidate(inspection, monkeypatch):
    node = os.getenv('FRAMEPILOT_NODE') or shutil.which('node')
    if not node or subprocess.run([node, '-e', "require.resolve('playwright')"], capture_output=True).returncode:
        pytest.skip('需要 Node.js 和 Playwright 验证真实审核页面')

    _, _, runtime, project, board, run_id, _ = inspection
    monkeypatch.setenv('ARK_VIDEO_REVIEW_MODEL', 'semantic-browser-fixture')
    monkeypatch.setenv('ARK_API_KEY', 'browser-fixture')
    calls = []
    errors = []

    class Reviewer:
        def review(self, model, manifest, clips):
            calls.append((model, manifest['kind']))
            assert manifest['videos'][0]['id'] == run_id
            assert clips[0]['data'][4:8] == b'ftyp'
            return {'findings': [{'check': 'prop', 'verdict': 'deviation', 'expected': '钥匙应在左手',
                'observed': '测试发现：钥匙换手',
                'evidence': [{'run_id': run_id, 'start_ms': 300, 'end_ms': 500}]}]}

    service = SemanticReviewService(runtime.store, reviewer=Reviewer())
    stopped = Event()

    def work():
        try:
            while not stopped.is_set():
                service.run_once()
                stopped.wait(.05)
        except Exception as error:
            errors.append(error)

    app = create_app(database_url=runtime.store.engine.url.render_as_string(hide_password=False), provider=FakeModel())
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        port = listener.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(app, host='127.0.0.1', log_level='error'))
        web = Thread(target=lambda: server.run(sockets=[listener]), daemon=True)
        worker = Thread(target=work, daemon=True)
        web.start()
        worker.start()
        try:
            deadline = time.monotonic() + 15
            while not server.started:
                assert web.is_alive() and time.monotonic() < deadline, '浏览器测试服务未启动'
                time.sleep(.05)
            origin = f'http://127.0.0.1:{port}'
            result = subprocess.run([node, 'tests/storyboard-semantic-review-integration.cjs'],
                cwd=Path(__file__).resolve().parents[1],
                env=dict(os.environ, FRAMEPILOT_REVIEW_UI_URL=f'{origin}/storyboard?project={project}',
                         FRAMEPILOT_REVIEW_UI_API=f'{origin}/api/production/projects/{project}/storyboards/{board["id"]}/semantic-reviews',
                         FRAMEPILOT_REVIEW_UI_RUN=run_id),
                capture_output=True, encoding='utf-8', errors='replace', timeout=60)
            assert not errors, errors
            assert result.returncode == 0, result.stdout + result.stderr
            assert calls == [('semantic-browser-fixture', 'single')]
            assert not runtime.list(project, board['id'])['runs'][0]['selected']
        finally:
            stopped.set()
            worker.join(timeout=15)
            server.should_exit = True
            web.join(timeout=15)
            assert not worker.is_alive() and not web.is_alive()
