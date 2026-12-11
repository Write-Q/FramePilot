"""Explicitly queued, version-bound suggestions for human video review."""
from contextlib import nullcontext
from datetime import datetime, timedelta, timezone
import hashlib
import os
from uuid import uuid4

import sqlalchemy as sa

from app.models import production_tables as tables
from app.production.chat import PlannerError
from app.production.inspection import InspectionService
from app.production.planning import digest
from app.production.semantic_review_contracts import validate_findings
from app.production.store import InvalidProduction, ProductionConflict
from app.production.video_sampling import sample_video


RULES_VERSION = 'semantic-review-1.0.0'
ACTIVE = ('queued', 'running')
ERRORS = {
    'invalid_output': '模型审核结果格式或时间证据无效。',
    'provider_error': '视觉模型服务未完成审核。',
    'outcome_unknown': '审核请求结果未知，请核对方舟用量。系统不会自动再次提交。',
    'source_changed': '分镜来源或候选已变化，未发出审核请求。',
    'input_unavailable': '视频无法读取、超出模型输入范围或抽帧失败。',
    'missing_key': '未配置可用的火山 API 密钥。',
    'configuration_changed': '审核配置已变化，请重新发起。',
}


def configured_model():
    model = os.getenv('ARK_VIDEO_REVIEW_MODEL', '').strip()
    return model if model and len(model) <= 120 and all(c.isascii() and (c.isalnum() or c in '-_') for c in model) else ''


class SemanticReviewService:
    def __init__(self, store, *, reviewer=None, video_runtime=None):
        self.store = store
        self.inspections = InspectionService(store, runtime=video_runtime)
        self.reviewer = reviewer

    def _runs(self, conn, project, series, run_ids):
        return [self.inspections.runtime._run(conn, project, series, identity) for identity in run_ids]

    @staticmethod
    def _current(row, board):
        manifest = row['manifest']
        return (row['storyboard_version_id'] == board['version_id'] and board['confirmation_effective']
                and manifest['source_version_id'] == board['source_version_id'])

    def _serialize(self, row, board):
        manifest = row['manifest']
        return {'id': row['id'], 'kind': manifest['kind'], 'version': manifest['version'],
                'run_ids': [item['id'] for item in manifest['videos']],
                'shot_keys': [item['shot_key'] for item in manifest['videos']],
                'model': manifest['model'], 'rules_version': manifest['rules_version'],
                'applicable': self._current(row, board), 'status': row['status'],
                'findings': row['findings'] or [], 'error': ERRORS.get(row['error'], ''),
                'created_at': row['created_at'].isoformat()}

    def create(self, project, series, request):
        return self._create(project, series, request)

    def _create(self, project, series, request, *, conn=None, candidate=None, selected_neighbor=None):
        jobs, intents = tables['semantic_video_reviews'], tables['semantic_video_review_intents']
        request_hash = digest({'board': series, 'kind': request.kind, 'runs': request.run_ids,
                               'version': request.expected_version})
        with (self.store.engine.begin() if conn is None else nullcontext(conn)) as conn:
            self.store._project(conn, project, lock=True)
            board = self.store._read(conn, project, series)
            intent = conn.execute(sa.select(intents).where(intents.c.project_id == project,
                intents.c.idempotency_key == request.idempotency_key)).mappings().first()
            if intent:
                if intent['request_sha256'] != request_hash:
                    raise ProductionConflict('幂等键已用于其他视频审核请求')
                row = conn.execute(sa.select(jobs).where(jobs.c.id == intent['review_id'])).mappings().one()
                return self._serialize(row, board)
            model = configured_model()
            if not model or not os.getenv('ARK_API_KEY'):
                raise InvalidProduction('请先配置火山视频审核模型及 API 密钥')
            runs = [candidate if candidate is not None and identity == candidate['id']
                    else self.inspections.runtime._run(conn, project, series, identity) for identity in request.run_ids]
            for run in runs:
                self.inspections._eligible(conn, project, series, run, request.expected_version)
            shots = board['content']['shots']
            order = {shot['key']: index for index, shot in enumerate(shots)}
            positions = [order[run['shot_key']] for run in runs]
            if request.kind == 'adjacent' and positions[1] != positions[0] + 1:
                raise ProductionConflict('请选择同一分镜版本中按顺序相邻的两个镜头候选')
            videos = [{'id': run['id'], 'shot_key': run['shot_key'], 'checksum': run['output']['checksum'],
                       'duration_ms': run['output']['metadata']['duration_ms']} for run in runs]
            manifest = {'kind': request.kind, 'version': board['version'], 'source_version_id': board['source_version_id'],
                        'board_hash': digest(board['content']), 'model': model, 'rules_version': RULES_VERSION,
                        'videos': videos, 'shots': [shots[i] for i in positions]}
            fingerprint = digest(manifest)
            row = conn.execute(sa.select(jobs).where(jobs.c.project_id == project, jobs.c.storyboard_id == series,
                jobs.c.fingerprint == fingerprint, jobs.c.status.in_(ACTIVE))).mappings().first()
            if row is None:
                if selected_neighbor is not None:
                    manifest['selected_neighbor'] = selected_neighbor
                row = conn.execute(jobs.insert().values(id=uuid4().hex, project_id=project, storyboard_id=series,
                    storyboard_version_id=board['version_id'], fingerprint=fingerprint, manifest=manifest,
                    status='queued').returning(jobs)).mappings().one()
            conn.execute(intents.insert().values(project_id=project, idempotency_key=request.idempotency_key,
                request_sha256=request_hash, review_id=row['id']))
            return self._serialize(row, board)

    def list(self, project, series):
        jobs = tables['semantic_video_reviews']
        with self.store.engine.connect() as conn:
            board = self.store._read(conn, project, series)
            rows = conn.execute(sa.select(jobs).where(jobs.c.project_id == project, jobs.c.storyboard_id == series)
                .order_by(jobs.c.created_at.desc(), jobs.c.id)).mappings()
            return {'configured': bool(configured_model() and os.getenv('ARK_API_KEY')),
                    'reviews': [self._serialize(row, board) for row in rows]}

    def _check_source(self, conn, row):
        project, manifest = row['project_id'], row['manifest']
        board = self.store._read(conn, project, row['storyboard_id'])
        if not self._current(row, board) or digest(board['content']) != manifest['board_hash']:
            raise ProductionConflict('审核来源已变化')
        neighbor = manifest.get('selected_neighbor')
        if neighbor is not None and self.inspections.runtime._selected(conn, project).get(
                (board['version_id'], neighbor['shot_key'])) != neighbor['run_id']:
            raise ProductionConflict('自动复审绑定的相邻选片已变化')

    def _media(self, row):
        project, series, manifest = row['project_id'], row['storyboard_id'], row['manifest']
        with self.store.engine.connect() as conn:
            self._check_source(conn, row)
            runs = self._runs(conn, project, series, [item['id'] for item in manifest['videos']])
        media = []
        for index, (run, saved) in enumerate(zip(runs, manifest['videos'], strict=True)):
            output = run['output']
            if run['status'] != 'succeeded' or not output or output['checksum'] != saved['checksum']:
                raise ProductionConflict('审核候选已变化')
            limit = 45_000_000 if manifest['kind'] == 'single' else 256 * 1024 * 1024
            if output['size_bytes'] > limit:
                raise ValueError('候选过大')
            path = self.inspections._available(run)
            with path.open('rb') as source:
                data = source.read(limit + 1)
            if len(data) > limit or hashlib.sha256(data).hexdigest() != saved['checksum']:
                raise ValueError('候选媒体已变化')
            if manifest['kind'] == 'single':
                media.append({'data': data, 'mime': output['mime_type']})
            else:
                media.append({'frames': sample_video(data, output['mime_type'], 4, window=('tail', 'head')[index])})
        return media

    def _ready_to_submit(self, row, claim):
        jobs = tables['semantic_video_reviews']
        project, series, manifest = row['project_id'], row['storyboard_id'], row['manifest']
        with self.store.engine.connect() as conn:
            current_claim = conn.execute(sa.select(jobs.c.claim_id).where(jobs.c.id == row['id'],
                jobs.c.status == 'running')).scalar_one_or_none()
            if current_claim != claim:
                return False
            self._check_source(conn, row)
            runs = self._runs(conn, project, series, [item['id'] for item in manifest['videos']])
            if any(run['status'] != 'succeeded' or (run['output'] or {}).get('checksum') != saved['checksum']
                   for run, saved in zip(runs, manifest['videos'], strict=True)):
                raise ProductionConflict('审核候选已变化')
        return True

    def run_once(self):
        jobs = tables['semantic_video_reviews']
        with self.store.engine.begin() as conn:
            conn.execute(jobs.update().where(jobs.c.status == 'running',
                jobs.c.started_at < datetime.now(timezone.utc) - timedelta(minutes=5)).values(
                    status='unknown', error='outcome_unknown', claim_id=None, finished_at=sa.func.now()))
            row = conn.execute(sa.select(jobs).where(jobs.c.status == 'queued').order_by(jobs.c.created_at, jobs.c.id)
                .with_for_update(skip_locked=True).limit(1)).mappings().first()
            if row is None:
                return False
            claim = uuid4().hex
            conn.execute(jobs.update().where(jobs.c.id == row['id']).values(status='running', claim_id=claim,
                started_at=sa.func.now()))
        status, error, findings = 'failed', None, None
        manifest = row['manifest']
        if configured_model() != manifest['model'] or manifest['rules_version'] != RULES_VERSION:
            error = 'configuration_changed'
        else:
            try:
                media = self._media(row)
                if not self._ready_to_submit(row, claim):
                    return True
            except (KeyError, ProductionConflict):
                error = 'source_changed'
            except (OSError, ValueError):
                error = 'input_unavailable'
            else:
                try:
                    if self.reviewer is None:
                        from app.production.ark_semantic_review import ArkSemanticReviewer
                        self.reviewer = ArkSemanticReviewer()
                    result = self.reviewer.review(manifest['model'], manifest, media)
                    durations = {item['id']: item['duration_ms'] for item in manifest['videos']}
                    sampled_times = None
                    if manifest['kind'] == 'adjacent':
                        sampled_times = {item['id']: {frame['at_ms'] for frame in candidate['frames']}
                            for item, candidate in zip(manifest['videos'], media, strict=True)}
                    findings = validate_findings(result, durations, sampled_times=sampled_times)
                    status = 'succeeded'
                except PlannerError as exc:
                    error = exc.code if exc.code in ERRORS else 'provider_error'
                    if error == 'outcome_unknown':
                        status = 'unknown'
                except ValueError:
                    error = 'invalid_output'
        with self.store.engine.begin() as conn:
            conn.execute(jobs.update().where(jobs.c.id == row['id'], jobs.c.status == 'running', jobs.c.claim_id == claim)
                .values(status=status, error=error, findings=findings, claim_id=None, finished_at=sa.func.now()))
        return True
