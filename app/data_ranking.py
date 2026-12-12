"""Small-project BM25 and rank fusion. All ranks start at one."""
from collections import Counter, defaultdict
from math import log1p
import re
from unicodedata import normalize

import jieba

CANDIDATES = 20
RRF_K = 60
K1 = 1.2
B = 0.75
_TOKEN = re.compile(r'[a-z0-9]+(?:[._-][a-z0-9]+)*|[\u3400-\u9fff]+')
_STOP = frozenset('的 了 是 在 和 与 有 一 也 就 都 将 把 为 及 或 吗 呢 请 如何 怎么 怎样 什么 哪个'.split())


def tokenize(value):
    for match in _TOKEN.finditer(normalize('NFKC', value).casefold()):
        token = match.group()
        if token.isascii():
            yield token
        else:
            for word in jieba.cut_for_search(token, HMM=False):
                if word not in _STOP:
                    yield word


class BM25Index:
    """Immutable after construction. One document per project-visible chunk."""

    def __init__(self, rows):
        self.rows = rows
        self.postings = defaultdict(list)
        lengths = []
        for index, row in enumerate(rows):
            counts = Counter(tokenize(row['quote']))
            lengths.append(sum(counts.values()))
            for word, count in counts.items():
                self.postings[word].append((index, count))
        average = sum(lengths) / len(lengths) if any(lengths) else 1
        self.norms = [K1 * (1 - B + B * length / average) for length in lengths]

    def search(self, query, limit):
        scores = defaultdict(float)
        matches = defaultdict(list)
        for word in dict.fromkeys(tokenize(query)):
            posting = self.postings.get(word, ())
            df = len(posting)
            idf = log1p((len(self.rows) - df + 0.5) / (df + 0.5))
            for index, tf in posting:
                scores[index] += idf * (K1 + 1) * tf / (tf + self.norms[index])
                matches[index].append(word)
        ranked = sorted(scores, key=lambda i: (-scores[i], i))
        return [dict(self.rows[i], score=scores[i], matched_terms=matches[i])
                for i in ranked[:limit]]


def fuse(semantic, bm25, limit):
    """Merge on citation identity. Never add cosine and BM25 scores directly."""
    combined = {}
    for channel, hits in (('semantic', semantic), ('bm25', bm25)):
        for rank, hit in enumerate(hits, 1):
            key = hit['version_id'], hit['ordinal']
            row = combined.setdefault(key, dict(hit, score=0.0, ranks={}, scores={}))
            row['ranks'][channel] = rank
            row['scores'][channel] = hit['score']
            row['score'] += 1 / (RRF_K + rank)
            if channel == 'bm25':
                row['matched_terms'] = hit['matched_terms']
    # Equal fused scores prefer the more precise lexical position.
    return sorted(combined.values(), key=lambda r: (
        -r['score'], r['ranks'].get('bm25', CANDIDATES + 1), r['title'], r['ordinal']
    ))[:limit]
