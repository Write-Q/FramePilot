"""Freeze the evidence and images used to redo one video candidate."""
import os
from typing import Literal

import sqlalchemy as sa
from pydantic import Field

from app.models import domain_tables as domain, production_tables as tables
from app.production.contracts import Contract
from app.production.planning import digest
from app.production.semantic_review_contracts import RunId
from app.production.store import InvalidProduction, ProductionConflict


MAX_REFERENCE_BYTES = 45_000_000
ROLES = {'scene': '场景布局与光线', 'wardrobe': '服装与配饰', 'character': '人物外观与身份'}


class ShotRedo(Contract):
    review_id: RunId
    original_run_id: RunId
    check: Literal['action', 'identity', 'prop', 'state', 'space']
    references: dict[Literal['scene', 'wardrobe', 'character'], RunId] = Field(min_length=1, max_length=3)
    use_first_frame: bool = Field(default=True, strict=True)
    direction: str = Field(default='', max_length=1000)


def redo_prompt(base, finding, neighbors, labels, direction):
    correction = f"本次必须修正的画面目标：{finding['expected']}。"
    if direction:
        correction += '\n本镜补充修正要求：' + direction
    lines = [correction, '按已确认分镜保留本镜叙事、对白与既定镜头语言。旧提示与修正目标冲突时，以本次修正为准。', base]
    for item in neighbors:
        label = '前镜结束，本镜开头需承接' if item['side'] == 'before' else '后镜开始，本镜结束需衔接'
        lines.append(f"{label}（{item['shot_key']}）：{item['state'] or '沿用已确认的连续性；未指定的状态不推断'}。只拍本镜内容。")
        if item.get('scene_change'):
            lines.append('相邻镜头属于不同场景。保留明确约定的叙事状态，本镜的场景、光线和地点按自己的分镜。')
    lines.extend(f'图{index}：{label}。' for index, label in enumerate(labels, 1))
    return '\n'.join(lines)


def _reference(runtime, conn, project, series, board, identity):
    row = runtime.images._run(conn, project, series, identity)
    selection = runtime.images._selected(conn, project)
    if (row['storyboard_version_id'] != board['version_id'] or row['status'] != 'succeeded'
            or selection.get(runtime.images._slot(row)) != identity):
        raise ProductionConflict('参考图须为当前分镜版本中已经选用的静态帧')
    media = domain['media_files']
    image = conn.execute(sa.select(media).where(media.c.project_id == project,
        media.c.id == row['media_id'])).mappings().one()
    return row, image


def prepare_redo(runtime, conn, project, series, board, shot_key, packet, request):
    from app.production.semantic_review import configured_model

    original = runtime._run(conn, project, series, request.original_run_id)
    jobs = tables['semantic_video_reviews']
    report = conn.execute(sa.select(jobs).where(jobs.c.project_id == project, jobs.c.storyboard_id == series,
        jobs.c.id == request.review_id)).mappings().first()
    if (original['status'] != 'succeeded' or original['shot_key'] != shot_key
            or original['storyboard_version_id'] != board['version_id'] or report is None
            or report['storyboard_version_id'] != board['version_id'] or report['status'] != 'succeeded'
            or report['manifest']['board_hash'] != digest(board['content'])
            or request.original_run_id not in {item['id'] for item in report['manifest']['videos']}):
        raise ProductionConflict('请选择同版本本镜视频及其已完成的审核报告')
    finding = next((item for item in report['findings'] if item['check'] == request.check and item['verdict'] == 'deviation'), None)
    if finding is None:
        raise InvalidProduction('请选择一条已标为偏差的审核项')

    shots = board['content']['shots']
    index = next(i for i, shot in enumerate(shots) if shot['key'] == shot_key)
    selected = runtime._selected(conn, project)
    neighbors = []
    for offset, side, state in ((-1, 'before', 'state_end'), (1, 'after', 'state_start')):
        if 0 <= index + offset < len(shots):
            shot = shots[index + offset]
            identity = selected.get((board['version_id'], shot['key']))
            if not identity:
                raise ProductionConflict(f"请先选用相邻镜头 {shot['key']} 的视频，供生成后复审")
            neighbors.append({'side': side, 'shot_key': shot['key'], 'state': shot.get(state, ''), 'run_id': identity,
                              'scene_change': shot['scene_key'] != shots[index]['scene_key']})
    review_model = configured_model()
    if neighbors and (not review_model or not os.getenv('ARK_API_KEY')):
        raise InvalidProduction('请先配置方舟视觉审核模型与密钥，以便生成后复审衔接')

    bindings = {}
    if request.use_first_frame:
        bindings[packet['first_frame']['run_id']] = ['本镜起幅，以该图的构图与起始状态为参考']
    for role, identity in sorted(request.references.items()):
        bindings.setdefault(identity, []).append(ROLES[role])
    references, labels = [], []
    for identity, roles in bindings.items():
        _, image = _reference(runtime, conn, project, series, board, identity)
        label = '、'.join(roles)
        labels.append(label)
        references.append({'run_id': identity, 'media_id': image['id'], 'checksum': image['checksum'],
            'size_bytes': image['size_bytes'], 'label': label})
    if sum(item['size_bytes'] for item in references) > MAX_REFERENCE_BYTES:
        raise InvalidProduction('全部参考图合计不可超过 45 MB，请选择更小的图片')
    return {'review_id': request.review_id, 'original_run_id': request.original_run_id, 'check': request.check,
        'finding': finding, 'neighbors': neighbors, 'references': references, 'review_model': review_model,
        'prompt': redo_prompt(packet['prompt'], finding, neighbors, labels, request.direction.strip())}


def reference_rows(runtime, conn, row, board, redo):
    from app.production.semantic_review import configured_model

    if redo['neighbors'] and (configured_model() != redo['review_model'] or not os.getenv('ARK_API_KEY')):
        raise ProductionConflict('复审模型配置已变化')
    project, series = row['project_id'], row['manifest']['storyboard_id']
    selected = runtime._selected(conn, project)
    if any(selected.get((board['version_id'], neighbor['shot_key'])) != neighbor['run_id']
           for neighbor in redo['neighbors']):
        raise ProductionConflict('相邻视频的选片已变化')
    images = []
    for saved in redo['references']:
        _, current = _reference(runtime, conn, project, series, board, saved['run_id'])
        if (current['id'] != saved['media_id'] or current['checksum'] != saved['checksum']
                or current['size_bytes'] != saved['size_bytes']):
            raise ProductionConflict('参考图已变化')
        images.append(current)
    return images


def queue_redo_reviews(runtime, conn, row, output):
    from app.production.semantic_review import SemanticReviewService, configured_model
    from app.production.semantic_review_contracts import SemanticReviewRequest

    redo = row['manifest']['redo']
    neighbors = redo['neighbors']
    if not neighbors:
        return {'redo_review_ids': []}
    if configured_model() != redo['review_model'] or not os.getenv('ARK_API_KEY'):
        return {'redo_review_error': '审核配置已变化，请在工作台手动复审。'}
    identity, project, series = row['id'], row['project_id'], row['manifest']['storyboard_id']
    board = runtime.store._read(conn, project, series)
    selected = runtime._selected(conn, project)
    review = SemanticReviewService(runtime.store, video_runtime=runtime)
    candidate = row | {'status': 'succeeded', 'output': output}
    ids, skipped = [], []
    for item in neighbors:
        if selected.get((board['version_id'], item['shot_key'])) != item['run_id']:
            skipped.append(item['shot_key'])
            continue
        pair = [item['run_id'], identity] if item['side'] == 'before' else [identity, item['run_id']]
        request = SemanticReviewRequest(kind='adjacent', run_ids=pair, expected_version=board['version'],
                                        idempotency_key=f"redo-{identity}-{item['side']}")
        try:
            with conn.begin_nested():
                report = review._create(project, series, request, conn=conn, candidate=candidate,
                    selected_neighbor={'shot_key': item['shot_key'], 'run_id': item['run_id']})
        except (KeyError, InvalidProduction, ProductionConflict):
            skipped.append(item['shot_key'])
        else:
            ids.append(report['id'])
    result = {'redo_review_ids': ids}
    if skipped:
        result['redo_review_error'] = f"这些衔接的分镜版本或选片已变化，请手动复审：{'、'.join(skipped)}。"
    return result
