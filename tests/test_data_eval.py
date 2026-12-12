"""Synthetic single-relevant-chunk comparison. No hosted API requests."""
import os
from time import perf_counter

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import text

from app.data_embedding import DataSettings
from app.main import create_app

EXAMPLES = [
    ('FP-429 表示请求频率超过上限。等待 60 秒后再发送。', 'FP-429 怎么处理？'),
    ('FP-409 表示资料版本冲突。重新载入最新稿。', 'FP-409 解决办法'),
    ('FP-404 表示项目编号不存在。请核对路径。', 'FP-404 是什么意思？'),
    ('FP-408 表示服务超时。请先确认执行结果。', 'FP-408 排障'),
    ('月台剪辑器 1.5 的导出入口在左侧工具栏。', '月台 1.5 在哪里导出？'),
    ('月台剪辑器 2.0 的导出入口在右上菜单。', '月台 2.0 在哪里导出？'),
    ('月台剪辑器 2.1 的导出入口在文件菜单。', '月台 2.1 版导出位置'),
    ('月台剪辑器 1.0 只支持导出静态图片。', '月台 1.0 可以导出什么？'),
    ('启用飞行模式后设备将停止无线通信。', '如何暂时断开全部无线连接？'),
    ('电池耗尽时连接充电器，绿灯亮起后拔掉。', '设备没电了怎么办？'),
    ('关机状态长按音量减键进入恢复菜单。', '进入恢复模式应该按哪个按钮？'),
    ('按住快门按钮三秒钟开始连续拍照。', '怎样一次连拍多张照片？'),
    ('车站北门在每天上午九点开放。', '从北门几点能进去？'),
    ('车站南门每天夜里十一点落锁。', '南门最迟何时关闭？'),
    ('展厅逢星期一谢绝访客。', '周几闭馆？'),
    ('遗失随身物品请向服务台登记。', '东西丢了去哪里求助？'),
    ('镜头缓缓拉远，空旷站台仅剩一个背影。', '如何用构图凸显孤独？'),
    ('快速剪辑、手持跟拍和呼吸声烘托焦虑。', '怎么营造紧张感？'),
    ('漫射光能减弱人物脸上的阴影。', '如何柔化面部明暗反差？'),
    ('逆光拍摄让轮廓在明亮的背景前形成剪影。', '怎么拍出人物剪影？'),
    ('阿澜把唯一一把铜钥匙藏进旧信封里。', '阿澜把钥匙放在哪里？'),
    ('小舟藏好车票，悄悄登上末班车。', '谁坐上了最后一班车？'),
    ('老林的手表永远停在下午四点。', '老林手表显示几点？'),
    ('旅人站在画面右侧，左边是空荡荡的长椅。', '长椅相对于旅人在哪里？'),
]


@pytest.mark.skipif(os.getenv('FRAMEPILOT_TEST_RERANK') != '1', reason='需要本机嵌入和精排权重')
def test_rerank_comparison(database_url):
    root = '/api/projects/eval/data'
    with TestClient(create_app(database_url=database_url, data_settings=DataSettings())) as client:
        with client.app.state.stories.repo.engine.begin() as conn:
            conn.execute(text("""INSERT INTO fp_projects(id,snapshot,max_calls,created_at)
                                 VALUES ('eval','{}',1,now())"""))
        for i, (body, _) in enumerate(EXAMPLES):
            result = client.post(root+'/sources', json=dict(title=str(i), body=body))
            assert result.status_code == 200, result.text
        for mode, rerank in [('bm25', False), ('semantic', False), ('hybrid', False), ('hybrid', True)]:
            ranks = []
            start = perf_counter()
            for i, (_, question) in enumerate(EXAMPLES):
                res = client.post(root+'/search', json=dict(query=question, mode=mode, limit=5, rerank=rerank))
                assert res.status_code == 200, res.text
                hits = res.json()
                if rerank:
                    assert hits and all('original_rank' in hit for hit in hits)
                ranks.append(next((j for j, hit in enumerate(hits, 1) if hit['title']==str(i)), 0))
            n = len(ranks)
            print(mode, rerank, 'top1', ranks.count(1), 'recall5', n-ranks.count(0),
                  'mrr5', round(sum(1/r for r in ranks if r)/n, 3), 'ms/query',
                  round(1000*(perf_counter()-start)/n), ranks)
