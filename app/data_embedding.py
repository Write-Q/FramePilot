"""Local Qwen3 embedding adapter. The model digest identifies a vector space."""
import os
import re

import httpx
from dotenv import dotenv_values
from fastapi import HTTPException
from pydantic import BaseModel, Field, model_validator

from app.database import ROOT

DEFAULT_MODEL = 'qwen3-embedding:0.6b'
DEFAULT_DIGEST = 'ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d'


class DataSettings(BaseModel):
    model: str = DEFAULT_MODEL
    digest: str = DEFAULT_DIGEST
    dimensions: int = Field(1024, ge=1, le=16000)
    batch_size: int = Field(8, ge=1, le=32)
    timeout: int = Field(120, ge=1, le=600)
    chunk_size: int = Field(480, ge=64, le=4096)
    overlap: int = Field(64, ge=0)

    @model_validator(mode='after')
    def validate_config(self):
        if self.chunk_size - self.overlap < 32:
            raise ValueError('分块步长至少为 32 字')
        if self.model != 'hash' and (
            not re.fullmatch(r'qwen3-embedding:(0\.6|4|8)b', self.model)
            or not re.fullmatch(r'[a-f0-9]{64}', self.digest)
        ):
            raise ValueError('请核对本地模型名称和摘要')
        return self

    @classmethod
    def load(cls):
        local = dotenv_values(ROOT / '.env')
        values = {}
        for key in cls.model_fields:
            name = 'FRAMEPILOT_DATA_' + key.upper()
            value = os.environ.get(name, local.get(name))
            if value is not None:
                values[key] = value
        return cls(**values)


class OllamaEmbedding:
    def __init__(self, settings, transport=None):
        self.settings = settings
        self.transport = transport
        self.dimensions = settings.dimensions
        self.name = f'ollama/{settings.model}@{settings.digest}/retrieval-v1/{self.dimensions}'

    def encode_query(self, query):
        prompt = 'Instruct: Retrieve the passages that best answer this question about the project.\nQuery: '
        return self.encode_documents([prompt + query])[0]

    def encode_documents(self, values):
        cfg = self.settings
        vectors = []
        try:
            with httpx.Client(base_url='http://127.0.0.1:11434', trust_env=False,
                              transport=self.transport, timeout=httpx.Timeout(cfg.timeout, connect=3)) as client:
                tags = client.get('/api/tags').raise_for_status().json()['models']
                digest = next((item['digest'] for item in tags if item['name'] == cfg.model), None)
                if digest is None:
                    raise HTTPException(503, f'请先运行 ollama pull {cfg.model}')
                if digest != cfg.digest:
                    raise HTTPException(503, '本机模型摘要已变化，请核实版本并更新配置后重建索引')
                for start in range(0, len(values), cfg.batch_size):
                    batch = values[start:start + cfg.batch_size]
                    response = client.post('/api/embed', json={
                        'model': cfg.model, 'input': batch, 'truncate': False,
                    }).raise_for_status().json()
                    result = response['embeddings']
                    if (response['model'] != cfg.model or not isinstance(result, list)
                            or len(result) != len(batch)):
                        raise HTTPException(502, 'Ollama 返回的模型或向量数量不符')
                    vectors.extend(result)
        except httpx.TimeoutException:
            raise HTTPException(504, '本机嵌入超时，请减小批量或调大超时') from None
        except httpx.RequestError:
            raise HTTPException(503, '无法连接本机 Ollama，请检查服务') from None
        except (httpx.HTTPStatusError, KeyError, TypeError, ValueError):
            raise HTTPException(502, '本机 Ollama 嵌入失败，请检查模型与输入长度') from None
        return vectors
