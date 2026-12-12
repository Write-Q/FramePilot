from math import log
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.data_agent import CharacterEmbedding
from app.data_embedding import DataSettings
from app.data_ranking import BM25Index, fuse, tokenize
from app.main import create_app


def test_tokens_preserve_versions_and_ids():
    tokens = list(tokenize('Ｓｅｅｄａｎｃｅ １.５ Pro，FP-429 和 api_v2 的远景构图'))
    assert tokens == ['seedance', '1.5', 'pro', 'fp-429', 'api_v2', '远景', '构图']


def test_bm25_positive_idf_length_saturation_and_empty():
    assert BM25Index([]).search('test', 1) == []
    assert BM25Index([dict(quote='...')]).search('test', 1) == []
    rows = [dict(quote='python ai ai dev'), dict(quote='python python web dev'),
            dict(quote='java web backend dev')]
    index = BM25Index(rows)
    first, second = index.search('Python ai ai', 20)
    assert first['score'] == pytest.approx(log(1.6) + log(4/1.5)*1.375)
    assert second['score'] == pytest.approx(log(1.6)*1.375)
    assert len(index.search('dev', 10)) == 3
    assert index.search('unmatched', 1) == []
    index = BM25Index([dict(quote='a b c d'), dict(quote='a')])
    assert index.search('a', 1)[0]['quote'] == 'a'


def test_rrf_dedupes_by_citation_before_limiting():
    def hit(vid, ordinal, score):
        return dict(version_id=vid, ordinal=ordinal, title='t', score=score, matched_terms=['t'])

    semantic = [hit('a', 1, .99), hit('a', 2, .2)]
    lexical = [hit('b', 2, 500), hit('a', 2, .001)]
    results = fuse(semantic, lexical, 10)
    assert len(results) == 3
    best, = fuse(semantic, lexical, 1)
    assert best == results[0]
    assert best['score'] == pytest.approx(2/62)
    assert best['ranks'] == {'semantic': 2, 'bm25': 2}
    assert best['scores'] == {'semantic': .2, 'bm25': .001}
    assert fuse([], [], 1) == []


def test_keywords_project_scope_cache_refresh_and_no_model(database_url):
    app = create_app(database_url=database_url, data_settings=DataSettings(model='hash'))
    with TestClient(app) as client:
        with app.state.stories.repo.engine.begin() as conn:
            conn.execute(text("""INSERT INTO fp_projects(id,snapshot,max_calls,created_at)
                                 VALUES ('a','{}',1,now()),('b','{}',1,now())"""))
            vector = conn.scalar(text("SELECT EXISTS (SELECT FROM pg_extension WHERE extname='vector')"))
        a, b = ['/api/projects/'+p+'/data' for p in 'ab']

        def save(root, body):
            response = client.post(root+'/sources', json=dict(title='说明', body=body))
            assert response.status_code == 200
            return response.json()['version_id']

        def search(root, mode='bm25', query='FP-429'):
            return client.post(root+'/search', json=dict(mode=mode, query=query, limit=1))

        assert search(a).json() == []
        assert search(a, 'invalid').status_code == 422
        old = save(a, 'FP-429 请稍后重试')
        before, = search(a).json()
        assert before['version_id'] == old
        assert save(b, 'FP-429 私有说明') != old
        with patch.object(CharacterEmbedding, 'encode_query', side_effect=AssertionError):
            assert search(a).json() == [before]
            assert search(b).json()[0]['quote'] == 'FP-429 私有说明'
            assert search(a).json() == [before]
        if vector:
            result, = search(a, 'hybrid').json()
            assert result['ranks'] == {'bm25': 1, 'semantic': 1}
            assert result['version_id'] == old
        else:
            assert search(a, 'hybrid').status_code == 503
        current = save(a, 'FP-500 服务异常')
        assert search(a).json() == []
        assert search(a, query='FP-500').json()[0]['version_id'] == current
        assert client.get(a+'/versions/'+old+'/chunks/1').json()['quote'] == before['quote']
        with app.state.stories.repo.engine.begin() as conn:
            conn.execute(text("UPDATE fp_data_embeddings SET model='old-model'"))
        assert search(a, query='FP-500').json()[0]['version_id'] == current
        if vector:
            assert search(a, 'hybrid').status_code == 409


def test_retrieval_comparison(database_url):
    """Run with FRAMEPILOT_TEST_OLLAMA=1 and pytest -s to see comparative metrics."""
    import os
    if os.getenv('FRAMEPILOT_TEST_OLLAMA') != '1':
        pytest.skip('需要本机 Ollama 和 pgvector')
    examples = [
        ('构图', '大面积留白，远景里只剩一个渺小的背影。', '怎样凸显孤独感？'),
        ('开放', '展厅每逢星期一谢绝访客，其余日期照常接待。', '周几闭馆？'),
        ('电池', '电池耗尽时请接上充电器，指示灯转绿即可拔掉。', '设备没电了怎么办？'),
        ('烘焙', '面粉加入酵母与温水，揉匀后静置至体积翻倍。', '做馒头如何发面？'),
        ('限流', '接口返回 FP-429 时，等待一分钟再试。', 'FP-429'),
        ('参数', '接口返回 FP-400 时，检查请求字段。', 'FP-400'),
        ('旧版', '剪辑器 1.5 版本的导出选项在工具栏。', '剪辑器 1.5 导出'),
        ('新版', '剪辑器 2.0 版本的导出选项在菜单里。', '剪辑器 2.0 导出'),
    ]
    root = '/api/projects/eval/data'
    with TestClient(create_app(database_url=database_url, data_settings=DataSettings())) as client:
        with client.app.state.stories.repo.engine.begin() as conn:
            conn.execute(text("""INSERT INTO fp_projects(id,snapshot,max_calls,created_at)
                                 VALUES ('eval','{}',1,now())"""))
        for title, body, _ in examples:
            response = client.post(root+'/sources', json=dict(title=title, body=body))
            assert response.status_code == 200, response.text
        for mode in ('semantic', 'bm25', 'hybrid'):
            ranks = []
            for title, _, query in examples:
                response = client.post(root+'/search', json=dict(query=query, mode=mode, limit=3))
                assert response.status_code == 200, response.text
                hits = response.json()
                assert len({(h['version_id'], h['ordinal']) for h in hits}) == len(hits) <= 3
                if mode == 'hybrid':
                    assert all(h['ranks'] for h in hits)
                ranks.append(next((i for i, h in enumerate(hits, 1) if h['title']==title), 0))
            print(mode, 'ranks (0=miss)', ranks, 'Top1', ranks.count(1)/len(ranks),
                  'Recall@3', sum(bool(i) for i in ranks)/len(ranks),
                  'MRR@3', sum(1/i for i in ranks if i)/len(ranks))
            if mode in ('hybrid', 'bm25'):
                assert ranks[4:6] == [1, 1]
