"""Transactional scene submission on the existing durable shot queue."""
from typing import Annotated

import sqlalchemy as sa
from pydantic import Field, field_validator

from app.models import production_tables as tables
from app.production.contracts import Contract, ProfileRef
from app.production.planning import digest
from app.production.store import InvalidProduction, ProductionConflict
from app.production.video_runtime import ERRORS


Key = Annotated[str, Field(pattern=r'^[A-Za-z0-9_-]{1,64}$')]
IntentKey = Annotated[str, Field(pattern=r'^[A-Za-z0-9_-]{16,64}$')]


class BatchRequest(Contract):
    expected_version: int = Field(ge=1, strict=True)
    scene_key: Key
    shot_keys: list[Key] = Field(min_length=1, max_length=30)
    profile: ProfileRef
    idempotency_key: IntentKey

    @field_validator('shot_keys')
    @classmethod
    def distinct(cls, value):
        if len(set(value)) != len(value):
            raise ValueError('批次不能重复选择同一镜头')
        return value


class BatchRetry(Contract):
    idempotency_key: IntentKey


class VideoBatches:
    def __init__(self, runtime):
        self.runtime = runtime
        self.store = runtime.store

    def _rows(self, conn, project, series, *, batch_id=None, version_id=None):
        t = tables['video_runs']
        group = t.c.manifest['batch']
        query = sa.select(t).where(t.c.project_id == project, t.c.manifest['storyboard_id'].astext == series,
                                   group['id'].astext.is_not(None))
        if batch_id is not None:
            query = query.where(group['id'].astext == batch_id)
        if version_id is not None:
            query = query.where(t.c.storyboard_version_id == version_id)
        return conn.execute(query.order_by(t.c.created_at, t.c.id)).mappings().all()

    @staticmethod
    def _latest(rows):
        by_shot = {}
        for row in rows:
            shot, batch = row['shot_key'], row['manifest']['batch']
            if shot not in by_shot or batch['attempt'] > by_shot[shot]['manifest']['batch']['attempt']:
                by_shot[shot] = row
        return sorted(by_shot.values(), key=lambda row: row['manifest']['batch']['position'])

    def _summary(self, project, series, rows, selected, board):
        first = rows[0]
        batch = first['manifest']['batch']
        current = (first['storyboard_version_id'] == board['version_id'] and board['confirmation_effective']
                   and board['version'] == board['current_version'])
        successful = {row['id'] for row in rows if row['status'] == 'succeeded'}
        items = []
        for row in self._latest(rows):
            identity, key = row['id'], row['shot_key']
            picked = selected.get((row['storyboard_version_id'], key))
            items.append({'id': identity, 'shot_key': key, 'status': row['status'], 'attempt': row['manifest']['batch']['attempt'],
                          'error': ERRORS.get(row['error_code'], ''), 'selected': picked == identity,
                          'selected_run_id': picked if picked in successful else None,
                          'media_url': f'/api/production/projects/{project}/storyboards/{series}/video-runs/{identity}/media'
                          if row['status'] == 'succeeded' else None})
        return {'id': batch['id'], 'scene_key': batch['scene_key'], 'version': first['manifest']['version'],
                'applicable': bool(current), 'rough_ready': bool(current and all(item['selected_run_id'] for item in items)),
                'shots': items}

    def list(self, project, series, version=None):
        with self.store.engine.connect().execution_options(isolation_level='REPEATABLE READ') as conn, conn.begin():
            board = self.store._read(conn, project, series, version)
            selected = self.runtime._selected(conn, project)
            groups = {}
            for row in self._rows(conn, project, series, version_id=board['version_id']):
                groups.setdefault(row['manifest']['batch']['id'], []).append(row)
            return {'batches': [self._summary(project, series, rows, selected, board)
                                for rows in reversed(list(groups.values()))]}

    def create(self, project, series, request):
        batch_id = digest([project, series, request.idempotency_key])[:32]
        fingerprint = digest(request.model_dump(mode='json') | {'shot_keys': sorted(request.shot_keys)})
        with self.store.engine.begin() as conn:
            self.store._project(conn, project, lock=True)
            rows = self._rows(conn, project, series, batch_id=batch_id)
            board = self.store._read(conn, project, series)
            if rows:
                if rows[0]['manifest']['batch']['request_hash'] != fingerprint:
                    raise ProductionConflict('幂等键已用于另一个批次请求')
            else:
                board = self.runtime.images._board(conn, project, series, request.expected_version)
                keys = set(request.shot_keys)
                ordered = [shot['key'] for shot in board['content']['shots']
                           if shot['key'] in keys and shot['scene_key'] == request.scene_key]
                if len(ordered) != len(keys):
                    raise InvalidProduction('请选择同一场戏内当前分镜的镜头')
                for position, shot_key in enumerate(ordered):
                    params = {'expected_version': request.expected_version, 'shot_key': shot_key,
                              'profile': request.profile, 'idempotency_key': digest(['batch', batch_id, shot_key])}
                    batch = {'id': batch_id, 'request_hash': fingerprint, 'scene_key': request.scene_key,
                             'position': position, 'attempt': 1}
                    try:
                        self.runtime.create(project, series, params, conn=conn, batch=batch)
                    except (InvalidProduction, ProductionConflict) as exc:
                        raise type(exc)(f'{shot_key}：{exc}') from None
                rows = self._rows(conn, project, series, batch_id=batch_id)
            return self._summary(project, series, rows, self.runtime._selected(conn, project), board)

    def retry(self, project, series, batch_id, previous_id, request):
        retry_key = digest(['batch-retry', batch_id, previous_id, request.idempotency_key])
        with self.store.engine.begin() as conn:
            self.store._project(conn, project, lock=True)
            rows = self._rows(conn, project, series, batch_id=batch_id)
            previous = next((row for row in rows if row['id'] == previous_id), None)
            if previous is None:
                raise KeyError(previous_id)
            manifest = previous['manifest']
            if not any(row['idempotency_key'] == retry_key for row in rows):
                latest = {row['shot_key']: row for row in self._latest(rows)}[previous['shot_key']]
                if latest['id'] != previous_id or previous['status'] != 'failed':
                    raise ProductionConflict('只能重跑本镜最近一次已明确失败的任务')
                params = {'expected_version': manifest['version'], 'shot_key': previous['shot_key'],
                          'profile': manifest['profile'], 'idempotency_key': retry_key}
                batch = manifest['batch'] | {'attempt': manifest['batch']['attempt'] + 1}
                self.runtime.create(project, series, params, conn=conn, batch=batch)
                rows = self._rows(conn, project, series, batch_id=batch_id)
            board = self.store._read(conn, project, series)
            return self._summary(project, series, rows, self.runtime._selected(conn, project), board)

    def rough_selection(self, conn, project, series, board, batch_id, selected):
        rows = self._rows(conn, project, series, batch_id=batch_id)
        if not rows:
            raise KeyError(batch_id)
        summary = self._summary(project, series, rows, selected, board)
        if not summary['rough_ready']:
            raise ProductionConflict('请先在当前分镜版本确认批次内每一镜的选片')
        return [item['selected_run_id'] for item in summary['shots']]
