"""Resolve the confirmed writer scope again for a specific storyboard request."""
from itertools import zip_longest

from fastapi import HTTPException
from sqlalchemy import text

from app.data_agent import Query, latest_sql
from app.data_ranking import tokenize
from app.domain import WriterKnowledge
from app.production.planning import digest
from app.production.store import ProductionConflict


def selection_for(project, state, mode):
    if mode == 'writer':
        if not state.get('writer_knowledge'):
            raise ProductionConflict('当前剧本没有保存选库或偏好，请刷新并重新选择资料范围')
        selection = WriterKnowledge.model_validate(state['writer_knowledge'])
    else:
        selection = WriterKnowledge(include_project=True)
    scopes = list(selection.library_ids)
    if selection.include_project:
        scopes.append(project)
    return selection, scopes


def catalog(conn, service, scopes, *, lock=False):
    """Compare all active versions, including new titles, before reserving a model call."""
    try:
        # The project row is already locked. Library imports lock the same owner rows.
        for scope in sorted(scopes, key=str):
            service.check(conn, scope, lock=lock)
        return [[str(vid) for vid in conn.scalars(text(latest_sql(scope)), {'project': scope})]
                for scope in scopes]
    except HTTPException as exc:
        raise ProductionConflict(f'分镜资料范围不可用。{exc.detail}') from None


def retrieve_board(service, engine, selection, scopes, versions, source, state, request, manual):
    preferences = {k: getattr(selection, k) for k in ('priority', 'style', 'checks')}
    context = dict(mode=request.knowledge_mode, preferences=preferences, sources=[],
                   search=selection.mode, query='', manual_count=len(manual), automatic_count=0)
    rows = [dict(row, origin='manual') for row in manual]
    remaining = 3000 - sum(len(row['quote']) for row in rows)
    if not scopes or len(rows) == 5 or not remaining:
        context['status'] = 'preferences_only' if not scopes else 'manual_budget_full'
        return rows, context
    parts = [selection.priority, request.instructions[:90], request.visual_style[:40],
             state.get('constraints', '')[:50], source['body'][:100], source['body'][-60:]]
    query = ' '.join(dict.fromkeys(p for p in parts if p))[:500]
    context['query'] = query
    if not any(versions) and not manual:
        raise ProductionConflict('所选资料库为空。请导入资料或改为仅手选，尚未调用分镜模型')
    try:
        ranked = service.retrieve_many(scopes, Query(query=query, limit=20, mode=selection.mode), engine)
    except HTTPException as exc:
        raise ProductionConflict(f'自动检索失败，尚未调用分镜模型。{exc.detail}') from None

    priority = set(tokenize(selection.priority))
    groups = []
    for scope, (owner, hits) in zip(scopes, ranked):
        private = isinstance(scope, str)
        # A positive vector score alone is not calibrated evidence for an external prompt.
        eligible = [r for r in hits if r.get('matched_terms')]
        eligible.sort(key=lambda r: -len(priority.intersection(r['matched_terms'])))
        context['sources'].append(dict(name='本项目资料' if private else owner,
                                       library_id=None if private else str(scope),
                                       candidates=len(hits), lexical=len(eligible)))
        groups.append(eligible)

    seen = {(r['version_id'], r['ordinal']) for r in rows}
    for batch in zip_longest(*groups):
        for info, hit in zip(context['sources'], batch):
            if not hit or len(rows) == 5 or len(hit['quote']) > remaining:
                continue
            key = str(hit['version_id']), hit['ordinal']
            if key in seen:
                continue
            seen.add(key)
            rows.append(dict(origin='automatic', library_id=info['library_id'], source=info['name'],
                             version_id=key[0], ordinal=key[1], title=hit['title'], version=hit['version'],
                             begin_at=hit['begin_at'], end_at=hit['end_at'], quote=hit['quote'],
                             matched_terms=hit['matched_terms'][:10]))
            remaining -= len(hit['quote'])
    if not rows:
        reason = ('匹配片段超出原文预算' if any(groups) else
                  '仅有向量候选，缺少关键词支持' if any(hits for _, hits in ranked) else '未命中相关资料')
        raise ProductionConflict(reason + '。请调整分镜要求或改为仅手选，尚未调用分镜模型')
    context.update(status='retrieved', automatic_count=len(rows)-len(manual))
    return rows, context


def input_digest(source, state, config, manual, selection, versions):
    return digest([source['id'], source['body'], state.get('card'), state.get('constraints'),
                   config.model_dump(mode='json'), manual, selection.model_dump(mode='json'), versions])
