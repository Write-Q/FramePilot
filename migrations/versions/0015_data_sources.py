"""Project-private sources. Keep plain PostgreSQL video installations upgradeable."""
from alembic import op
import sqlalchemy as sa

revision = '0015_data_sources'
down_revision = '0014_semantic_reviews'
branch_labels = depends_on = None


def upgrade():
    conn = op.get_bind()
    if conn.scalar(sa.text("SELECT EXISTS (SELECT FROM pg_available_extensions WHERE name='vector')")):
        op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.execute("""
        CREATE TABLE fp_data_versions (
            id uuid PRIMARY KEY,
            project_id varchar(64) NOT NULL,
            title varchar(160) NOT NULL,
            version integer NOT NULL CHECK (version > 0),
            body text NOT NULL,
            model text NOT NULL,
            chunk_size integer NOT NULL,
            overlap integer NOT NULL,
            UNIQUE (project_id, title, version)
        )
    """)
    op.execute("""
        CREATE TABLE fp_data_chunks (
            version_id uuid REFERENCES fp_data_versions(id),
            ordinal integer NOT NULL,
            begin_at integer NOT NULL,
            end_at integer NOT NULL CHECK (end_at > begin_at),
            embedding real[] NOT NULL,
            PRIMARY KEY (version_id, ordinal)
        )
    """)


def downgrade():
    if op.get_bind().scalar(sa.text('SELECT EXISTS (SELECT FROM fp_data_versions)')):
        raise RuntimeError('资料版本非空，拒绝删除历史引用')
    op.drop_table('fp_data_chunks')
    op.drop_table('fp_data_versions')
