"""Project-scoped text retrieval. All positions are Unicode code point offsets."""
from hashlib import blake2s
from math import isfinite
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import text

SIZE, OVERLAP = 480, 64


class CharacterEmbedding:
    name = 'char-1-2-blake2s-v1-1024'
    dimensions = 1024

    def encode(self, value):
        value = ''.join(value.casefold().split())
        vector = [0.0] * self.dimensions
        for n in (1, 2):
            for i in range(len(value) - n + 1):
                digest = blake2s(value[i:i+n].encode(), digest_size=4).digest()
                vector[int.from_bytes(digest, 'big') % self.dimensions] += n
        return vector


def encode(model, value):
    vector = model.encode(value)
    if len(vector) != model.dimensions or not all(map(isfinite, vector)) or not any(vector):
        raise HTTPException(502, '向量无效，未写入资料')
    return vector


def chunks(body):
    for start in range(0, len(body), SIZE - OVERLAP):
        end = min(start + SIZE, len(body))
        if body[start:end].strip():
            yield start, end
        if end == len(body):
            break


class Input(BaseModel):
    @field_validator('*', check_fields=False)
    @classmethod
    def valid(cls, value):
        if isinstance(value, str) and (not value.strip() or '\x00' in value):
            raise ValueError('请输入有效文本')
        return value


class Source(Input):
    title: str = Field(max_length=160)
    body: str = Field(max_length=50000)


class Query(Input):
    query: str = Field(max_length=500)
    limit: int = Field(default=5, ge=1, le=20)


LATEST = """
    SELECT DISTINCT ON (title) id, title, version, model
    FROM fp_data_versions WHERE project_id=:project
    ORDER BY title, version DESC
"""
REFERENCE = """
    SELECT v.id AS version_id, v.title, v.version, v.model,
           c.ordinal, c.begin_at, c.end_at,
           substring(v.body FROM c.begin_at+1 FOR c.end_at-c.begin_at) AS quote
"""


class PgVectorSearch:
    def search(self, conn, project, model, query):
        # Exact scan over active project versions, before LIMIT. No ANN recall loss.
        rows = conn.execute(text(f"""
            WITH active AS ({LATEST})
            {REFERENCE}, 1 - (c.embedding::vector <=> CAST(:q AS vector)) AS score
            FROM active a JOIN fp_data_versions v ON v.id=a.id
            JOIN fp_data_chunks c ON c.version_id=v.id
            WHERE a.model=:model
            ORDER BY score DESC, v.title, c.ordinal LIMIT :k
        """), dict(project=project, model=model.name, q=encode(model, query.query),
                   k=query.limit)).mappings()
        return [dict(row) for row in rows if row.score > 0]


def make_router(model=None, searcher=None):
    model = model or CharacterEmbedding()
    searcher = searcher or PgVectorSearch()
    router = APIRouter(prefix='/api/projects/{project_id}/data', tags=['DataAgent'])

    def check(conn, project_id, lock=False):
        sql = 'SELECT id FROM fp_projects WHERE id=:project'
        if not conn.scalar(text(sql + (' FOR UPDATE' if lock else '')), dict(project=project_id)):
            raise HTTPException(404, '项目不存在')

    @router.get('/sources')
    def sources(project_id: str, request: Request):
        with request.app.state.stories.repo.engine.connect() as conn:
            check(conn, project_id)
            return [dict(r) for r in conn.execute(text(LATEST), dict(project=project_id)).mappings()]

    @router.post('/sources')
    def ingest(project_id: str, source: Source, request: Request):
        engine = request.app.state.stories.repo.engine
        with engine.connect() as conn:
            check(conn, project_id)
        title = source.title.strip()
        parts = [dict(ordinal=i, start=s, end=e, vec=encode(model, source.body[s:e]))
                 for i, (s, e) in enumerate(chunks(source.body), 1)]
        with engine.begin() as conn:
            check(conn, project_id, lock=True)
            previous = conn.execute(text("""
                SELECT id, version, model, body, chunk_size, overlap FROM fp_data_versions
                WHERE project_id=:project AND title=:title ORDER BY version DESC LIMIT 1
            """), dict(project=project_id, title=title)).first()
            if previous and tuple(previous[2:]) == (model.name, source.body, SIZE, OVERLAP):
                return dict(version_id=previous.id, version=previous.version, created=False)
            vid = uuid4()
            version = previous.version + 1 if previous else 1
            conn.execute(text("""
                INSERT INTO fp_data_versions(id, project_id, title, version, body, model, chunk_size, overlap)
                VALUES (:id, :project, :title, :version, :body, :model, :size, :overlap)
            """), dict(id=vid, project=project_id, title=title, version=version,
                       body=source.body, model=model.name, size=SIZE, overlap=OVERLAP))
            conn.execute(text("""
                INSERT INTO fp_data_chunks(version_id, ordinal, begin_at, end_at, embedding)
                VALUES (:vid, :ordinal, :start, :end, :vec)
            """), [dict(p, vid=vid) for p in parts])
            return dict(version_id=vid, version=version, created=True)

    @router.post('/search')
    def search(project_id: str, query: Query, request: Request):
        with request.app.state.stories.repo.engine.connect() as conn:
            check(conn, project_id)
            if not conn.scalar(text("SELECT EXISTS (SELECT FROM pg_extension WHERE extname='vector')")):
                raise HTTPException(503, '当前库未启用 pgvector，请参阅 docs/postgresql.md')
            return searcher.search(conn, project_id, model, query)

    @router.get('/versions/{vid}/chunks/{ordinal}')
    def reference(project_id: str, vid: UUID, ordinal: int, request: Request):
        with request.app.state.stories.repo.engine.connect() as conn:
            check(conn, project_id)
            row = conn.execute(text(REFERENCE + """
                , v.body FROM fp_data_versions v JOIN fp_data_chunks c ON c.version_id=v.id
                WHERE v.project_id=:project AND v.id=:vid AND c.ordinal=:ordinal
            """), dict(project=project_id, vid=vid, ordinal=ordinal)).mappings().first()
            if not row:
                raise HTTPException(404, '引用不存在')
            return dict(row)

    return router
