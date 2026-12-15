"""创作板关系视图：真实 FastAPI + 临时 PostgreSQL + Edge；确定性多镜规划器。"""
import os
from pathlib import Path
import shutil
import socket
import subprocess
from threading import Thread
import time

import pytest
import uvicorn

from app.main import create_app
from tests.test_story import FakeModel
from tests.test_storyboard_generation import Planner
from tests.test_storyboard_reviews import Reviewer

STORY = '小禾把唯一的钥匙交给阿林。小禾随后用这把钥匙打开门。'
BOARD = {
    'schema_version': 1, 'title': '钥匙', 'aspect_ratio': '16:9', 'visual_style': '夜晚门口，暖光',
    'scenes': [
        {'key': 'scene-1', 'title': '门前', 'source_quote': '小禾把唯一的钥匙交给阿林。'},
        {'key': 'scene-2', 'title': '开门', 'source_quote': '小禾随后用这把钥匙打开门。'}
    ],
    'shots': [
        {'key': 'shot-1', 'scene_key': 'scene-1', 'source_quote': '钥匙交给阿林', 'purpose': '交代钥匙归属',
         'action': '小禾将钥匙递给阿林', 'duration_ms': 4000, 'shot_size': '中景', 'camera_angle': '平视',
         'camera_motion': '缓慢推进', 'state_start': '钥匙在小禾手中', 'state_end': '钥匙在阿林手中'},
        {'key': 'shot-2', 'scene_key': 'scene-1', 'source_quote': '小禾把唯一的钥匙交给阿林', 'purpose': '确认交接动作',
         'action': '两人的手停在半空', 'duration_ms': 3200, 'shot_size': '近景', 'camera_angle': '略低',
         'camera_motion': '固定', 'state_start': '手伸向对方', 'state_end': '钥匙换手'},
        {'key': 'shot-3', 'scene_key': 'scene-2', 'source_quote': '打开门', 'purpose': '进入下一场',
         'action': '阿林用钥匙推开门', 'duration_ms': 3600, 'shot_size': '全景', 'camera_angle': '平视',
         'camera_motion': '跟移', 'state_start': '门关闭', 'state_end': '门打开'}
    ]
}


def test_storyboard_relations_browser(database_url, tmp_path):
    node = shutil.which('node')
    if not node or subprocess.run([node, '-e', "require.resolve('playwright')"], capture_output=True).returncode:
        pytest.skip('需要 Node.js 和已安装的 Playwright')
    app = create_app(database_url=database_url, provider=FakeModel(), storyboard_provider=Planner(BOARD), review_provider=Reviewer())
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
                pytest.fail('关系视图测试服务启动失败')
            time.sleep(.05)
        result = subprocess.run([node, 'tests/storyboard-relations.test.cjs'],
            cwd=Path(__file__).resolve().parents[1], env=dict(
                os.environ, FRAMEPILOT_UI_URL=f'http://127.0.0.1:{port}',
                FRAMEPILOT_EVIDENCE_DIR=os.environ.get('FRAMEPILOT_EVIDENCE_DIR') or str(tmp_path / 'evidence')),
            capture_output=True, encoding='utf-8', errors='replace', timeout=150)
        assert result.returncode == 0, result.stdout + result.stderr
    finally:
        server.should_exit = True
        thread.join(timeout=15)
        listener.close()
        assert not thread.is_alive()
