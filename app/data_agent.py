"""Project-private and standalone library retrieval. All positions are Unicode code point offsets."""
from hashlib import blake2s
from math import isfinite
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, ValidationError, field_validator
from sqlalchemy import text
from app.data_embedding import DataSettings, OllamaEmbedding
from app.data_pins import pins
from app.data_ranking import BM25Index, CANDIDATES, fuse
from app.data_reranker import LocalReranker
from app.data_qa import ProjectReader, respond, select_config
from app.production.contracts import ProfileRef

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

    encode_query = encode

    def encode_documents(self, values):
        return [self.encode(v) for v in values]


def encode(model, values, *, query=False):
    if query:
        vectors = [model.encode_query(values[0])]
    else:
        vectors = model.encode_documents(values)
    if not isinstance(vectors, list) or len(vectors) != len(values):
        raise HTTPException(502, '模型返回的向量数量不符')
    for vector in vectors:
        if (not isinstance(vector, list) or len(vector) != model.dimensions
                or not all(type(x) in (float, int) and abs(x) <= 3.4e38 and isfinite(x) for x in vector)
                or not any(abs(x) >= 1e-38 for x in vector)):
            raise HTTPException(502, '模型返回的向量无效')
    return vectors


def chunks(body, size=SIZE, overlap=OVERLAP):
    for start in range(0, len(body), size - overlap):
        end = min(start + size, len(body))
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


class Library(Input):
    name: str = Field(max_length=80)


class Source(Input):
    title: str = Field(max_length=160)
    body: str = Field(max_length=50000)


class Query(Input):
    query: str = Field(max_length=500)
    limit: int = Field(default=5, ge=1, le=20)
    mode: Literal['semantic', 'bm25', 'hybrid'] = 'semantic'
    rerank: bool = False


class Question(Query):
    mode: Literal['semantic', 'bm25', 'hybrid'] = 'hybrid'
    auto: bool = False
    route_profile: ProfileRef | None = None
    answer_profile: ProfileRef | None = None


def owner_column(scope):
    # Only typed library routes / validated selections pass UUIDs. Project IDs are always strings.
    return 'library_id' if isinstance(scope, UUID) else 'project_id'


def latest_sql(scope):
    return f"""
    SELECT DISTINCT ON (title) id, title, version, model, chunk_size, overlap
    FROM fp_data_versions WHERE {owner_column(scope)}=:project
    ORDER BY title, version DESC
    """


REFERENCE = """
    SELECT v.id AS version_id, v.title, v.version,
           c.ordinal, c.begin_at, c.end_at,
           substring(v.body FROM c.begin_at+1 FOR c.end_at-c.begin_at) AS quote
"""


def sources_for(conn, project, model):
    return conn.execute(text(f"""
        WITH active AS ({latest_sql(project)})
        SELECT a.*, NOT EXISTS (
            SELECT FROM fp_data_chunks c
            WHERE c.version_id=a.id AND NOT EXISTS (
                SELECT FROM fp_data_embeddings e
                WHERE e.version_id=c.version_id AND e.ordinal=c.ordinal
                AND e.model=:model AND e.dimensions=:dim
            )
        ) AS indexed
        FROM active a ORDER BY a.title
    """), dict(project=project, model=model.name, dim=model.dimensions)).mappings().all()


def save_vectors(conn, vid, model, vectors):
    conn.execute(text("""
        INSERT INTO fp_data_embeddings(version_id, ordinal, model, dimensions, embedding)
        VALUES (:vid, :ordinal, :model, :dim, :vec)
        ON CONFLICT (version_id, ordinal, model) DO UPDATE
        SET embedding=EXCLUDED.embedding, dimensions=EXCLUDED.dimensions
    """), [dict(vid=vid, ordinal=i, model=model.name, dim=model.dimensions, vec=vec)
           for i, vec in enumerate(vectors, 1)])


class PgVectorSearch:
    def search(self, conn, project, model, vector, limit):
        rows = conn.execute(text(f"""
            WITH active AS ({latest_sql(project)})
            {REFERENCE}, e.model, 1 - (e.embedding::vector <=> CAST(:q AS vector)) AS score
            FROM active a JOIN fp_data_versions v ON v.id=a.id
            JOIN fp_data_chunks c ON c.version_id=v.id
            JOIN fp_data_embeddings e ON e.version_id=c.version_id AND e.ordinal=c.ordinal
            WHERE e.model=:model AND e.dimensions=:dim
            ORDER BY score DESC, v.title, c.ordinal LIMIT :k
        """), dict(project=project, model=model.name, dim=model.dimensions,
                   q=vector, k=limit)).mappings()
        return [dict(row) for row in rows if row.score > 0]


def check_libraries(conn):
    if not conn.scalar(text("SELECT to_regclass('fp_data_libraries') IS NOT NULL")):
        raise HTTPException(503, '使用独立知识库需要升级至 0018，请参阅 docs/postgresql.md')


class ProjectRetrieval:
    """Shared project-scoped retrieval for the data API and creation workflows."""

    def __init__(self, model=None, searcher=None, *, settings=None, reranker=None):
        try:
            cfg = settings or DataSettings.load()
        except ValidationError:
            # A DataAgent configuration error must not prevent the video service starting.
            cfg = None
        if cfg:
            model = model or (CharacterEmbedding() if cfg.model == 'hash' else OllamaEmbedding(cfg))
        self.settings, self.model = cfg, model
        self.searcher = searcher or PgVectorSearch()
        self.reranker = reranker or LocalReranker()
        # Hold one immutable index per app. Check project and all visible version IDs on every read.
        self.cached = (None, None)

    def check(self, conn, project_id, lock=False):
        if self.settings is None:
            raise HTTPException(503, '请检查 FRAMEPILOT_DATA 配置，分块大小减重叠需至少 32 字')
        library = isinstance(project_id, UUID)
        if library:
            check_libraries(conn)
        sql = ('SELECT name FROM fp_data_libraries WHERE id=:project' if library
               else 'SELECT id FROM fp_projects WHERE id=:project')
        owner = conn.scalar(text(sql + (' FOR UPDATE' if lock else '')), dict(project=project_id))
        if not owner:
            raise HTTPException(404, '知识库不存在' if library else '项目不存在')
        if not conn.scalar(text("SELECT to_regclass('fp_data_embeddings') IS NOT NULL")):
            raise HTTPException(503, '资料表尚未升级至 0016，请参阅 docs/postgresql.md')

        return owner

    def candidates(self, conn, project_id, query, vector, limit):
        model = self.model
        count = CANDIDATES if query.mode == 'hybrid' else limit
        if vector is not None:
            sources = sources_for(conn, project_id, model)
            if any(not r.indexed for r in sources):
                raise HTTPException(409, '请重建缺失的模型索引，或切换到关键词检索')
            semantic = self.searcher.search(conn, project_id, model, vector, count)
            if query.mode == 'semantic':
                return semantic
        else:
            sources = conn.execute(text(latest_sql(project_id)), dict(project=project_id)).mappings().all()
        key = project_id, tuple(r.id for r in sources)
        previous, index = self.cached
        if key != previous:
            rows = conn.execute(text(f"""
                WITH active AS ({latest_sql(project_id)})
                {REFERENCE}
                FROM active a JOIN fp_data_versions v ON v.id=a.id
                JOIN fp_data_chunks c ON c.version_id=v.id
                ORDER BY v.title, c.ordinal
            """), dict(project=project_id)).mappings().all()
        if key != previous:
            index = BM25Index(rows)
            self.cached = key, index
        keywords = index.search(query.query, count)
        if query.mode == 'bm25':
            return keywords
        return fuse(semantic, keywords, limit)

    def retrieve_many(self, scopes, query, engine):
        """Encode once, then read every selected scope and both channels in one snapshot."""
        vector = None
        if query.mode != 'bm25':
            with engine.connect() as conn:
                for scope in scopes:
                    self.check(conn, scope)
                if not conn.scalar(text("SELECT EXISTS (SELECT FROM pg_extension WHERE extname='vector')")):
                    raise HTTPException(503, '当前库未启用 pgvector，可切换到关键词检索')
            vector = encode(self.model, [query.query], query=True)[0]
        limit = max(10, query.limit) if query.rerank else query.limit
        with engine.connect().execution_options(isolation_level='REPEATABLE READ') as conn:
            owners = [self.check(conn, scope) for scope in scopes]
            groups = [self.candidates(conn, scope, query, vector, limit) for scope in scopes]
        if query.rerank:
            groups = [self.reranker.rank(query.query, rows) for rows in groups]
        return [(owner, rows[:query.limit]) for owner, rows in zip(owners, groups)]

    def retrieve(self, project_id, query, engine):
        return self.retrieve_many([project_id], query, engine)[0][1]


def make_router(model=None, searcher=None, *, settings=None, planner=None, reranker=None, retrieval=None):
    service = retrieval or ProjectRetrieval(model, searcher, settings=settings, reranker=reranker)
    cfg, model = service.settings, service.model
    check, retrieve = service.check, service.retrieve
    if cfg:
        size, overlap = cfg.chunk_size, cfg.overlap
    router = APIRouter(prefix='/api/projects/{project_id}/data', tags=['DataAgent'])

    @router.get('/settings')
    def settings_info(project_id: str, request: Request):
        with request.app.state.stories.repo.engine.connect() as conn:
            check(conn, project_id)
            enabled = conn.scalar(text("SELECT EXISTS (SELECT FROM pg_extension WHERE extname='vector')"))
            return dict(model=cfg.model, dimensions=model.dimensions, chunk_size=size,
                        overlap=overlap, pgvector=enabled)

    @router.get('/sources')
    def sources(project_id: str, request: Request):
        with request.app.state.stories.repo.engine.connect() as conn:
            check(conn, project_id)
            return [dict(r) for r in sources_for(conn, project_id, model)]

    def latest(conn, project, title):
        return conn.execute(text(f"""
            SELECT id, version, body, chunk_size, overlap FROM fp_data_versions
            WHERE {owner_column(project)}=:project AND title=:title ORDER BY version DESC LIMIT 1
        """), dict(project=project, title=title)).first()

    def index(engine, project, title, body, expected=None):
        offsets = list(chunks(body, size, overlap))
        # Model inference must never hold a connection or a project lock.
        vectors = encode(model, [body[s:e] for s, e in offsets])
        with engine.begin() as conn:
            check(conn, project, lock=True)
            previous = latest(conn, project, title)
            if expected is not None and (not previous or previous.id != expected):
                raise HTTPException(409, '资料已有新版，请刷新后重试')
            created = not previous or tuple(previous[2:]) != (body, size, overlap)
            if created:
                vid = uuid4()
                version = previous.version + 1 if previous else 1
                conn.execute(text(f"""
                    INSERT INTO fp_data_versions(id, {owner_column(project)}, title, version, body, model, chunk_size, overlap)
                    VALUES (:id, :project, :title, :version, :body, :model, :size, :overlap)
                """), dict(id=vid, project=project, title=title, version=version,
                           body=body, model=model.name, size=size, overlap=overlap))
                conn.execute(text("""
                    INSERT INTO fp_data_chunks(version_id, ordinal, begin_at, end_at)
                    VALUES (:vid, :ordinal, :start, :end)
                """), [dict(vid=vid, ordinal=i, start=s, end=e)
                       for i, (s, e) in enumerate(offsets, 1)])
            else:
                vid, version = previous.id, previous.version
            save_vectors(conn, vid, model, vectors)
            return dict(version_id=vid, version=version, created=created)

    @router.post('/sources')
    def ingest(project_id: str, source: Source, request: Request):
        engine = request.app.state.stories.repo.engine
        with engine.connect() as conn:
            check(conn, project_id)
        return index(engine, project_id, source.title.strip(), source.body)

    @router.post('/versions/{vid}/reindex')
    def reindex(project_id: str, vid: UUID, request: Request):
        engine = request.app.state.stories.repo.engine
        with engine.connect() as conn:
            check(conn, project_id)
            source = conn.execute(text(f"""
                SELECT title, body FROM fp_data_versions WHERE {owner_column(project_id)}=:project AND id=:vid
            """), dict(project=project_id, vid=vid)).first()
            if not source:
                raise HTTPException(404, '资料不存在')
            if latest(conn, project_id, source.title).id != vid:
                raise HTTPException(409, '只允许重建最新版')
        return index(engine, project_id, source.title, source.body, expected=vid)

    @router.post('/search')
    def search(project_id: str, query: Query, request: Request):
        return retrieve(project_id, query, request.app.state.stories.repo.engine)

    @router.get('/roles')
    def roles(project_id: str, request: Request):
        with request.app.state.stories.repo.engine.connect() as conn:
            check(conn, project_id)
            defaults = {}
            for role in ('data_answer', 'data_route'):
                try:
                    defaults[role] = select_config(conn, role, None).model
                except HTTPException:
                    defaults[role] = None
            return defaults

    @router.post('/ask')
    def ask(project_id: str, query: Question, request: Request):
        repo = request.app.state.stories.repo
        engine = repo.engine
        with engine.connect() as conn:
            check(conn, project_id)
            configs = {'data_answer': select_config(conn, 'data_answer', query.answer_profile)}
            if query.auto:
                configs['data_route'] = select_config(conn, 'data_route', query.route_profile)
        reader = ProjectReader(repo, project_id, configs, planner)
        result = respond(query.query, reader, lambda: retrieve(project_id, query, engine), auto=query.auto)
        result['models'] = {key: cfg.model for key, cfg in configs.items()}
        with engine.connect() as conn:
            check(conn, project_id)
            if result['citations']:
                active = set(conn.execute(text(latest_sql(project_id)), dict(project=project_id)).scalars())
                if any(row['version_id'] not in active for row in result['citations']):
                    raise HTTPException(409, '问答期间资料已更新，请重新提问')
        return result

    def check_pins(conn):
        if not conn.scalar(text("SELECT to_regclass('fp_data_pins') IS NOT NULL")):
            raise HTTPException(503, '创作依据需要升级至 0017')

    @router.get('/pins')
    def list_pins(project_id: str, request: Request):
        with request.app.state.stories.repo.engine.connect() as conn:
            check(conn, project_id)
            check_pins(conn)
            return pins(conn, project_id)

    @router.put('/pins/{vid}/{ordinal}')
    @router.delete('/pins/{vid}/{ordinal}')
    def update_pin(project_id: str, vid: UUID, ordinal: int, request: Request):
        with request.app.state.stories.repo.engine.begin() as conn:
            check(conn, project_id, lock=True)
            check_pins(conn)
            params = dict(project=project_id, vid=vid, ordinal=ordinal)
            title = conn.scalar(text("""
                SELECT v.title FROM fp_data_versions v JOIN fp_data_chunks c ON c.version_id=v.id
                WHERE v.project_id=:project AND v.id=:vid AND c.ordinal=:ordinal
            """), params)
            if title is None:
                raise HTTPException(404, '资料片段不存在')
            if request.method == 'PUT':
                if latest(conn, project_id, title).id != vid:
                    raise HTTPException(409, '资料已更新，请重新检索')
                conn.execute(text("""
                    INSERT INTO fp_data_pins(version_id, ordinal) VALUES (:vid,:ordinal)
                    ON CONFLICT DO NOTHING
                """), params)
            else:
                conn.execute(text('DELETE FROM fp_data_pins WHERE version_id=:vid AND ordinal=:ordinal'), params)
            return pins(conn, project_id)

    @router.get('/versions/{vid}/chunks/{ordinal}')
    def reference(project_id: str, vid: UUID, ordinal: int, request: Request):
        with request.app.state.stories.repo.engine.connect() as conn:
            check(conn, project_id)
            row = conn.execute(text(REFERENCE + f"""
                , v.body, v.model FROM fp_data_versions v JOIN fp_data_chunks c ON c.version_id=v.id
                WHERE v.{owner_column(project_id)}=:project AND v.id=:vid AND c.ordinal=:ordinal
            """), dict(project=project_id, vid=vid, ordinal=ordinal)).mappings().first()
            if not row:
                raise HTTPException(404, '引用不存在')
            return dict(row)

    libraries = APIRouter(prefix='/api/knowledge/libraries', tags=['知识库'])

    @libraries.get('')
    def list_libraries(request: Request):
        with request.app.state.stories.repo.engine.connect() as conn:
            check_libraries(conn)
            return [dict(r) for r in conn.execute(text("""
                SELECT l.id, l.name, count(DISTINCT v.title) AS documents
                FROM fp_data_libraries l LEFT JOIN fp_data_versions v ON v.library_id=l.id
                GROUP BY l.id ORDER BY l.name
            """)).mappings()]

    @libraries.post('', status_code=201)
    def create_library(library: Library, request: Request):
        with request.app.state.stories.repo.engine.begin() as conn:
            check_libraries(conn)
            row = conn.execute(text("""
                INSERT INTO fp_data_libraries(id, name) VALUES (:id, :name)
                ON CONFLICT (name) DO NOTHING RETURNING id, name
            """), dict(id=uuid4(), name=library.name.strip())).mappings().first()
            if not row:
                raise HTTPException(409, '已有同名知识库')
            return dict(row)

    @libraries.get('/{library_id}/sources')
    def library_sources(library_id: UUID, request: Request):
        return sources(library_id, request)

    @libraries.post('/{library_id}/sources')
    def import_source(library_id: UUID, source: Source, request: Request):
        return ingest(library_id, source, request)

    @libraries.post('/{library_id}/search')
    def search_library(library_id: UUID, query: Query, request: Request):
        return search(library_id, query, request)

    @libraries.post('/{library_id}/versions/{vid}/reindex')
    def reindex_library(library_id: UUID, vid: UUID, request: Request):
        return reindex(library_id, vid, request)

    @libraries.get('/{library_id}/versions/{vid}/chunks/{ordinal}')
    def library_reference(library_id: UUID, vid: UUID, ordinal: int, request: Request):
        return reference(library_id, vid, ordinal, request)

    routes = APIRouter()
    routes.include_router(router)
    routes.include_router(libraries)
    return routes
