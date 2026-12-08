"""Volcengine visual understanding transport used by the review worker."""
import base64
from dataclasses import dataclass
import json

from app.production.ark import _Transport
from app.production.chat import PlannerError
from app.production.semantic_review_contracts import ReviewOutput


@dataclass(frozen=True)
class RequestConfig:
    api_key_env: str = 'ARK_API_KEY'
    timeout_seconds: int = 90


def _data_url(mime, data):
    return 'data:' + mime + ';base64,' + base64.b64encode(data).decode('ascii')


def _text(text):
    return {'type': 'input_text', 'text': text}


class ArkSemanticReviewer:
    def __init__(self, *, client=None):
        self.transport = _Transport(client=client)

    def review(self, model, manifest, media):
        scope = ('检查单镜的动作、人物、道具和起止状态。' if manifest['kind'] == 'single' else
                 '比较两个相邻候选的衔接，检查人物、道具归属、起止状态和空间关系。允许分镜明确要求的变化。'
                 '跨镜证据的起止时间都必须选自所提供的帧时间戳，可用同一帧作为起点和终点。')
        instruction = (scope + '分镜为预期数据，只使用视频证据报告实际观察。遮挡或未采到的瞬间返回 insufficient_evidence。'
                       '不要从画面左右推断解剖左右手。用视频候选自己的毫秒时间轴，偏差需要可复核的时间证据。'
                       '只返回一个 JSON 对象，字段遵循如下结构：' +
                       json.dumps(ReviewOutput.model_json_schema(), ensure_ascii=False))
        user_content = [_text(json.dumps({'expected_shots': manifest['shots']}, ensure_ascii=False))]
        for video, item in zip(manifest['videos'], media, strict=True):
            user_content.append(_text(f"候选 {video['id']}，源视频时长 {video['duration_ms']} 毫秒。"))
            if manifest['kind'] == 'single':
                user_content.append({'type': 'input_video', 'video_url': _data_url(item['mime'], item['data'])})
            else:
                for frame in item['frames']:
                    user_content.extend((_text(f"候选 {video['id']} 原视频 {frame['at_ms']} 毫秒"),
                        {'type': 'input_image', 'image_url': _data_url('image/jpeg', frame['data'])}))
        response = self.transport._json(RequestConfig(), 'POST', '/responses', invalid_code='invalid_output',
            payload={'model': model, 'store': False, 'input': [{'role': 'system', 'content': [_text(instruction)]},
                                               {'role': 'user', 'content': user_content}]})
        try:
            if response['status'] != 'completed':
                raise ValueError()
            parts = [part['text'] for message in response['output'] if message['type'] == 'message'
                     for part in message['content'] if part['type'] == 'output_text']
            return json.loads(''.join(parts))
        except (KeyError, ValueError, TypeError):
            raise PlannerError('火山审核没有返回可用的结构化结果。', 'invalid_output') from None
