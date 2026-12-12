"""Separate model-specific vectors from immutable text and citation offsets."""
from alembic import op
import sqlalchemy as sa

revision = '0016_data_embeddings'
down_revision = '0015_data_sources'
branch_labels = depends_on = None


def upgrade():
    op.create_check_constraint('ck_data_window', 'fp_data_versions',
                               'overlap >= 0 AND overlap < chunk_size')
    op.create_check_constraint('ck_data_position', 'fp_data_chunks',
                               'ordinal > 0 AND begin_at >= 0')
    op.execute("""
        CREATE TABLE fp_data_embeddings (
            version_id uuid NOT NULL,
            ordinal integer NOT NULL,
            model text NOT NULL,
            dimensions integer NOT NULL,
            embedding real[] NOT NULL,
            PRIMARY KEY (version_id, ordinal, model),
            FOREIGN KEY (version_id, ordinal) REFERENCES fp_data_chunks(version_id, ordinal),
            CONSTRAINT ck_data_vector CHECK (
                array_ndims(embedding) = 1 AND dimensions > 0 AND cardinality(embedding) = dimensions
                AND array_position(embedding, NULL) IS NULL
                AND 'Infinity'::real > ALL(embedding)
                AND '-Infinity'::real < ALL(embedding)
                AND 0 <> ANY(embedding)
            )
        )
    """)
    op.execute("""
        INSERT INTO fp_data_embeddings(version_id, ordinal, model, dimensions, embedding)
        SELECT c.version_id, c.ordinal, v.model, cardinality(c.embedding), c.embedding
        FROM fp_data_chunks c JOIN fp_data_versions v ON v.id=c.version_id
    """)
    # Transactional DDL. An incompatible legacy vector aborts the entire upgrade.
    op.drop_column('fp_data_chunks', 'embedding')


def downgrade():
    if op.get_bind().scalar(sa.text("""
        SELECT EXISTS (
            SELECT FROM fp_data_embeddings e JOIN fp_data_versions v ON v.id=e.version_id
            WHERE e.model <> v.model
        )
    """)):
        raise RuntimeError('存在额外模型索引，拒绝丢失数据')
    op.add_column('fp_data_chunks', sa.Column('embedding', sa.ARRAY(sa.REAL)))
    op.execute("""
        UPDATE fp_data_chunks c SET embedding=e.embedding FROM fp_data_embeddings e
        WHERE e.version_id=c.version_id AND e.ordinal=c.ordinal
    """)
    op.alter_column('fp_data_chunks', 'embedding', nullable=False)
    op.drop_table('fp_data_embeddings')
    op.drop_constraint('ck_data_position', 'fp_data_chunks')
    op.drop_constraint('ck_data_window', 'fp_data_versions')
