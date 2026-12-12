"""Run the integrated workbench or one worker against the same isolated database."""
import argparse
import os
import runpy
import secrets
import subprocess
import sys

import uvicorn
from sqlalchemy import URL

from app.database import ROOT
from scripts.init_db import initialize

PROJECT = 'framepilot-data-local'


def start_database(*, worker=False):
    password_file = ROOT / '.runtime' / 'data-local.password'
    password_file.parent.mkdir(exist_ok=True)
    if not worker and not password_file.exists():
        with password_file.open('x', encoding='ascii') as file:
            file.write(secrets.token_hex(32))
    password = password_file.read_text(encoding='ascii').strip()
    env = dict(os.environ, POSTGRES_PASSWORD=password, POSTGRES_PORT='0',
               FRAMEPILOT_POSTGRES_IMAGE='pgvector/pgvector:pg17')
    compose = ['docker', 'compose', '-f', str(ROOT / 'compose.yaml'), '-p', PROJECT]
    if not worker:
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
    if not worker:
        initialize(os.environ['DATABASE_URL'])


def main():
    parser = argparse.ArgumentParser(description='启动整合工作台，或显式运行指定队列')
    parser.add_argument('--worker', choices=['media', 'video', 'semantic_review', 'editing'])
    parser.add_argument('--once', action='store_true', help='只处理一个队列步骤')
    args = parser.parse_args()
    if args.once and not args.worker:
        parser.error('--once 需要指定 --worker')
    start_database(worker=bool(args.worker))
    if args.worker:
        sys.argv = [sys.argv[0]] + (['--once'] if args.once else [])
        runpy.run_module(f'scripts.{args.worker}_worker', run_name='__main__')
    else:
        uvicorn.run('app.main:app', host='127.0.0.1', port=8011)


if __name__ == '__main__':
    main()
