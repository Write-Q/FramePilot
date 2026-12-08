"""Requests and findings for model-assisted video review."""
from typing import Annotated, Literal

from pydantic import Field, model_validator

from app.production.contracts import Contract


RunId = Annotated[str, Field(min_length=1, max_length=64)]


class SemanticReviewRequest(Contract):
    kind: Literal['single', 'adjacent']
    run_ids: list[RunId] = Field(min_length=1, max_length=2)
    expected_version: int = Field(ge=1, strict=True)
    idempotency_key: str = Field(pattern=r'^[A-Za-z0-9_-]{16,64}$')

    @model_validator(mode='after')
    def candidate_count(self):
        required = 1 if self.kind == 'single' else 2
        if len(self.run_ids) != required or len(set(self.run_ids)) != required:
            raise ValueError('单镜审核需要一个候选，跨镜审核需要两个不同候选')
        return self


class Evidence(Contract):
    run_id: RunId
    start_ms: int = Field(ge=0, strict=True)
    end_ms: int = Field(ge=0, strict=True)


class Finding(Contract):
    check: Literal['action', 'identity', 'prop', 'state', 'space']
    verdict: Literal['pass', 'deviation', 'insufficient_evidence']
    expected: str = Field(min_length=1, max_length=500)
    observed: str = Field(min_length=1, max_length=500)
    evidence: list[Evidence] = Field(max_length=4)


class ReviewOutput(Contract):
    findings: list[Finding] = Field(min_length=1, max_length=5)


def validate_findings(value, durations, *, sampled_times=None):
    output = ReviewOutput.model_validate(value)
    if len({item.check for item in output.findings}) != len(output.findings):
        raise ValueError('同一检查项不能重复')
    for item in output.findings:
        if item.verdict == 'deviation' and not item.evidence:
            raise ValueError('偏差必须提供时间证据')
        for evidence in item.evidence:
            duration = durations.get(evidence.run_id)
            if duration is None or not evidence.start_ms <= evidence.end_ms <= duration:
                raise ValueError('证据不属于审核候选或超出视频时长')
            if sampled_times is not None:
                timestamps = sampled_times.get(evidence.run_id, set())
                if evidence.start_ms not in timestamps or evidence.end_ms not in timestamps:
                    raise ValueError('跨镜证据必须引用实际发送的帧时间戳')
    return output.model_dump(mode='json')['findings']
