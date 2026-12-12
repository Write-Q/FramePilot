"""Saved project evidence points to immutable version/ordinal pairs."""
from alembic import op
import sqlalchemy as sa

revision = '0017_data_pins'
down_revision = '0016_data_embeddings'
branch_labels = depends_on = None


def upgrade():
    op.create_table('fp_data_pins',
        sa.Column('version_id', sa.UUID, primary_key=True),
        sa.Column('ordinal', sa.Integer, primary_key=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.ForeignKeyConstraint(['version_id', 'ordinal'], ['fp_data_chunks.version_id', 'fp_data_chunks.ordinal']))


def downgrade():
    if op.get_bind().scalar(sa.text('SELECT EXISTS (SELECT FROM fp_data_pins)')):
        raise RuntimeError('存在已保存的创作依据，拒绝丢弃')
    op.drop_table('fp_data_pins')
