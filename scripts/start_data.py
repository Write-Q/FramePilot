"""Run DataAgent in a separate Compose project, leaving the video DB untouched."""
import os
import secrets
import subprocess

import uvicorn
from sqlalchemy import URL

from app.database import ROOT
from scripts.init_db import initialize

PROJECT = 'framepilot-data-local'


def start_database():
    password_file = ROOT / '.runtime' / 'data-local.password'
    password_file.parent.mkdir(exist_ok=True)
    if not password_file.exists():
        with password_file.open('x', encoding='ascii') as file:
            file.write(secrets.token_hex(32))
    password = password_file.read_text(encoding='ascii').strip()
    env = dict(os.environ, POSTGRES_PASSWORD=password, POSTGRES_PORT='0',
               FRAMEPILOT_POSTGRES_IMAGE='pgvector/pgvector:pg17')
    compose = ['docker', 'compose', '-f', str(ROOT / 'compose.yaml'), '-p', PROJECT]
    subprocess.run([*compose, 'up', '-d', '--no-recreate', '--wait', 'db'],
                   cwd=ROOT, env=env, check=True)
    endpoint = subprocess.check_output([*compose, 'port', 'db', '5432'],
                                       cwd=ROOT, env=env, text=True).strip()
    host, port = endpoint.split(':')
    if host != '127.0.0.1':
        raise RuntimeError('独立资料库必须只监听本机')
    url = URL.create('postgresql+psycopg', username='framepilot', password=password,
                     host=host, port=int(port), database='framepilot')
    os.environ['DATABASE_URL'] = url.render_as_string(hide_password=False)
    initialize(os.environ['DATABASE_URL'])


if __name__ == '__main__':
    start_database()
    uvicorn.run('app.main:app', host='127.0.0.1', port=8011)
