"""Project identity is checked in the API before data access."""
import sqlalchemy as sa


def register_data(metadata):
    libraries = sa.Table('fp_data_libraries', metadata,
        sa.Column('id', sa.UUID, primary_key=True),
        sa.Column('name', sa.String(80), nullable=False, unique=True))
    versions = sa.Table('fp_data_versions', metadata,
        sa.Column('id', sa.UUID, primary_key=True),
        sa.Column('project_id', sa.String(64)),
        sa.Column('library_id', sa.UUID, sa.ForeignKey(libraries.c.id, name='fk_data_library')),
        sa.CheckConstraint('(project_id IS NULL) <> (library_id IS NULL)', name='ck_data_owner'),
        sa.Column('title', sa.String(160), nullable=False),
        sa.Column('version', sa.Integer, nullable=False),
        sa.Column('body', sa.Text, nullable=False),
        sa.Column('model', sa.Text, nullable=False),  # original ingestion model
        sa.Column('chunk_size', sa.Integer, nullable=False),
        sa.Column('overlap', sa.Integer, nullable=False),
        sa.UniqueConstraint('project_id', 'title', 'version'),
        sa.UniqueConstraint('library_id', 'title', 'version', name='uq_data_library_version'),
        sa.CheckConstraint('version > 0'),
        sa.CheckConstraint('overlap >= 0 AND overlap < chunk_size', name='ck_data_window'))
    chunks = sa.Table('fp_data_chunks', metadata,
        sa.Column('version_id', sa.UUID, sa.ForeignKey(versions.c.id), primary_key=True),
        sa.Column('ordinal', sa.Integer, primary_key=True),
        sa.Column('begin_at', sa.Integer, nullable=False),
        sa.Column('end_at', sa.Integer, nullable=False),
        sa.CheckConstraint('end_at > begin_at'),
        sa.CheckConstraint('ordinal > 0 AND begin_at >= 0', name='ck_data_position'))
    embeddings = sa.Table('fp_data_embeddings', metadata,
        sa.Column('version_id', sa.UUID, primary_key=True),
        sa.Column('ordinal', sa.Integer, primary_key=True),
        sa.Column('model', sa.Text, primary_key=True),
        sa.Column('dimensions', sa.Integer, nullable=False),
        sa.Column('embedding', sa.ARRAY(sa.REAL), nullable=False),
        sa.ForeignKeyConstraint(['version_id', 'ordinal'], [chunks.c.version_id, chunks.c.ordinal]),
        sa.CheckConstraint("""array_ndims(embedding) = 1 AND dimensions > 0 AND cardinality(embedding) = dimensions
            AND array_position(embedding, NULL) IS NULL
            AND 'Infinity'::real > ALL(embedding) AND '-Infinity'::real < ALL(embedding)
            AND 0 <> ANY(embedding)""", name='ck_data_vector'))
    pins = sa.Table('fp_data_pins', metadata,
        sa.Column('version_id', sa.UUID, primary_key=True),
        sa.Column('ordinal', sa.Integer, primary_key=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.ForeignKeyConstraint(['version_id', 'ordinal'], [chunks.c.version_id, chunks.c.ordinal]))
    return dict(libraries=libraries, versions=versions, chunks=chunks, embeddings=embeddings, pins=pins)
