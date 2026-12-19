"""Bounded, server-resolved references for one writer turn."""
from itertools import zip_longest

from app.data_agent import Query
from app.data_ranking import tokenize
from app.domain import WriterKnowledge


def snapshot(engine, retrieval, state, selection, answer):
    if selection is None:
        selection = WriterKnowledge.model_validate(state.get('writer_knowledge') or {})
    scopes = list(selection.library_ids)
    if selection.include_project:
        scopes.append(state['project_id'])
    if not scopes and not any((selection.priority, selection.style, selection.checks)):
        return None

    direction = next((d['outline'] for d in state.get('directions', [])
                      if d['id'] == answer.get('direction_id')), '')
    parts = (selection.priority, answer.get('feedback', '')[:90], direction[:80],
             state['original_story'][:100], state['constraints'][:70], state['draft'][-80:])
    query = ' '.join(dict.fromkeys(p for p in parts if p))[:500]
    result = dict(selection=selection.model_dump(mode='json'), action=answer.get('action', 'start'),
                  source_version=state['version'], query=query if scopes else '', sources=[], references=[])
    if not scopes:
        return result

    request = Query(query=query, mode=selection.mode, limit=20)
    priority = set(tokenize(selection.priority))
    groups = []
    ranked = retrieval.retrieve_many(scopes, request, engine)
    for scope, (owner, rows) in zip(scopes, ranked):
        private = scope == state['project_id']
        result['sources'].append(dict(library_id=None if private else str(scope),
                                      name='本项目资料' if private else owner, candidates=len(rows)))
        if priority:
            rows.sort(key=lambda r: -len(priority.intersection(r.get('matched_terms', []))))
        groups.append(rows)

    # Independently ranked libraries have incomparable scores. Interleave them.
    remaining = 3000
    for batch in zip_longest(*groups):
        for source, row in zip(result['sources'], batch):
            if not row:
                continue
            quote = row['quote'][:min(750, remaining)]
            result['references'].append(dict(
                library_id=source['library_id'], source=source['name'], title=row['title'],
                version_id=str(row['version_id']), version=row['version'], ordinal=row['ordinal'],
                begin_at=row['begin_at'], end_at=row['begin_at'] + len(quote), quote=quote))
            remaining -= len(quote)
            if len(result['references']) == 5 or not remaining:
                return result
    return result


def updates(state, current):
    if current is None:
        return {'writer_knowledge': None} if state.get('writer_knowledge') else {}
    return dict(writer_knowledge=current['selection'],
                writer_history=[*state.get('writer_history', []), current])


def writer_payload(state, task):
    selection = state.get('writer_knowledge')
    if not selection or task not in ('brainstorm', 'plan', 'compose', 'revise', 'review'):
        return {}
    return dict(writer_preferences={k: selection[k] for k in ('priority', 'style', 'checks')},
                project_evidence=state['writer_history'][-1]['references'])
