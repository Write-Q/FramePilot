"""Optional CPU cross-encoder. Only load the two verified local artifacts."""
from hashlib import file_digest
from math import isfinite
from threading import Lock

from fastapi import HTTPException
from app.database import ROOT

MODEL_DIR = ROOT / '.runtime' / 'bge-reranker-base'
REVISION = '280bcc27a84e0b898c251e06fddb25171bd9b101'
FILES = {
    'tokenizer.json': '48564c5c7d3fa64d85d95e65414a542385f88b0f128fd8d4163fd7a57f2be05c',
    'onnx/model_quantized.onnx': 'dd98f3e67837d23210a6b7550c08cced4f61845b940ac45be3565840a10f3244',
}


def verified(path, digest):
    if not path.is_file():
        return False
    with path.open('rb') as source:
        return file_digest(source, 'sha256').hexdigest() == digest


class LocalReranker:
    def __init__(self):
        self.lock = Lock()
        self.session = None

    def load(self):
        import onnxruntime as ort
        from tokenizers import Tokenizer
        for name, digest in FILES.items():
            if not verified(MODEL_DIR / name.split('/')[-1], digest):
                raise ValueError('invalid model file')
        self.tokenizer = Tokenizer.from_file(str(MODEL_DIR / 'tokenizer.json'))
        self.tokenizer.enable_truncation(max_length=512)
        self.tokenizer.enable_padding(pad_id=1, pad_token='<pad>')
        options = ort.SessionOptions()
        options.intra_op_num_threads = 4
        self.session = ort.InferenceSession(str(MODEL_DIR / 'model_quantized.onnx'),
                                            options, providers=['CPUExecutionProvider'])

    def rank(self, question, rows):
        if not rows:
            return []
        with self.lock:
            try:
                import numpy as np
                if self.session is None:
                    self.load()
                results = []
                for start in range(0, len(rows), 4):
                    batch = rows[start:start + 4]
                    tokens = self.tokenizer.encode_batch([(question, row['quote']) for row in batch])
                    inputs = {'input_ids': np.array([t.ids for t in tokens], dtype=np.int64),
                              'attention_mask': np.array([t.attention_mask for t in tokens], dtype=np.int64)}
                    scores = self.session.run(None, inputs)[0].reshape(-1)
                    for i, (row, score) in enumerate(zip(batch, scores, strict=True), start + 1):
                        if not isfinite(score):
                            raise ValueError('invalid score')
                        results.append(dict(row, rerank_score=float(score), original_rank=i))
                return sorted(results, key=lambda r: -r['rerank_score'])
            except Exception as exc:
                raise HTTPException(503, '本地精排不可用，请检查模型文件与依赖，或关闭精排') from exc
