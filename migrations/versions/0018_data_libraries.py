"""Allow a document to belong to a standalone library or a private project."""
from alembic import op
import sqlalchemy as sa

revision = '0018_data_libraries'
down_revision = '0017_data_pins'
branch_labels = depends_on = None


def upgrade():
    op.create_table('fp_data_libraries',
                    sa.Column('id', sa.UUID, primary_key=True),
                    sa.Column('name', sa.String(80), nullable=False, unique=True))
    op.add_column('fp_data_versions', sa.Column('library_id', sa.UUID,
                  sa.ForeignKey('fp_data_libraries.id', name='fk_data_library')))
    op.create_unique_constraint('uq_data_library_version', 'fp_data_versions',
                                ['library_id', 'title', 'version'])
    op.create_check_constraint('ck_data_owner', 'fp_data_versions',
                               '(project_id IS NULL) <> (library_id IS NULL)')
    op.alter_column('fp_data_versions', 'project_id', nullable=True)


def downgrade():
    if op.get_bind().scalar(sa.text('SELECT EXISTS (SELECT FROM fp_data_libraries)')):
        raise RuntimeError('存在独立知识库，拒绝丢弃')
    op.alter_column('fp_data_versions', 'project_id', nullable=False)
    op.drop_constraint('ck_data_owner', 'fp_data_versions')
    op.drop_constraint('uq_data_library_version', 'fp_data_versions')
    op.drop_column('fp_data_versions', 'library_id')
    op.drop_table('fp_data_libraries')
