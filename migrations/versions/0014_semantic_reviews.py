"""Frozen initial video semantic review queue."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = '0014_semantic_reviews'
down_revision = '0013_assistant'
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    metadata = sa.MetaData()
    sa.Table('fp_storyboard_versions', metadata, autoload_with=bind)
    for table in _frozen_tables(metadata).values():
        table.create(bind)


def downgrade():
    if op.get_bind().execute(sa.text('SELECT EXISTS(SELECT 1 FROM fp_semantic_video_reviews)')).scalar():
        raise RuntimeError('Video review history is not empty; forward migration required.')
    op.drop_table('fp_semantic_video_review_intents')
    op.drop_table('fp_semantic_video_reviews')


def _frozen_tables(metadata):
    jobs = sa.Table('fp_semantic_video_reviews', metadata,
        sa.Column('id', sa.String(64), primary_key=True),
        sa.Column('project_id', sa.String(64), nullable=False),
        sa.Column('storyboard_version_id', sa.String(64), nullable=False),
        sa.Column('storyboard_id', sa.String(64), nullable=False),
        sa.Column('fingerprint', sa.String(64), nullable=False),
        sa.Column('manifest', JSONB, nullable=False),
        sa.Column('status', sa.String(16), nullable=False),
        sa.Column('claim_id', sa.String(64)),
        sa.Column('findings', JSONB(none_as_null=True)),
        sa.Column('error', sa.String(40)),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column('started_at', sa.DateTime(timezone=True)),
        sa.Column('finished_at', sa.DateTime(timezone=True)),
        sa.UniqueConstraint('project_id', 'id', name='uq_semantic_review_owned'),
        sa.ForeignKeyConstraint(['project_id', 'storyboard_version_id'], ['fp_storyboard_versions.project_id', 'fp_storyboard_versions.id']),
        sa.CheckConstraint("status IN ('queued','running','succeeded','failed','unknown')", name='ck_semantic_review_status'),
        sa.CheckConstraint("(status = 'running') = (claim_id IS NOT NULL)", name='ck_semantic_review_claim'),
        sa.CheckConstraint("(status = 'succeeded') = (findings IS NOT NULL)", name='ck_semantic_review_findings'),
        sa.CheckConstraint("(status IN ('queued','running')) = (finished_at IS NULL)", name='ck_semantic_review_finished'))
    sa.Index('ix_semantic_review_queue', jobs.c.created_at, postgresql_where=jobs.c.status == 'queued')
    sa.Index('ix_semantic_review_history', jobs.c.project_id, jobs.c.storyboard_id, jobs.c.created_at)
    sa.Index('uq_semantic_review_active', jobs.c.project_id, jobs.c.fingerprint,
             unique=True, postgresql_where=jobs.c.status.in_(('queued', 'running')))
    intents = sa.Table('fp_semantic_video_review_intents', metadata,
        sa.Column('project_id', sa.String(64), primary_key=True),
        sa.Column('idempotency_key', sa.String(64), primary_key=True),
        sa.Column('review_id', sa.String(64), nullable=False),
        sa.Column('request_sha256', sa.String(64), nullable=False),
        sa.ForeignKeyConstraint(['project_id', 'review_id'], ['fp_semantic_video_reviews.project_id', 'fp_semantic_video_reviews.id']))
    return {'semantic_video_reviews': jobs, 'semantic_video_review_intents': intents}
