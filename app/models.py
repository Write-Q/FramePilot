"""业务表结构；LangGraph 自己管理检查点表，不与正文历史混用。"""
from datetime import datetime
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Project(Base):
    __tablename__ = 'fp_projects'
    __table_args__ = (CheckConstraint('max_calls > 0', name='ck_fp_projects_budget'),)
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    # 可变的状态和暂停信息保留为 JSONB 快照；额度和创建时间独立建列。
    snapshot: Mapped[dict] = mapped_column(JSONB)
    max_calls: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class StoryVersion(Base):
    __tablename__ = 'fp_versions'
    __table_args__ = (CheckConstraint('version >= 1', name='ck_fp_versions_positive'),)
    project_id: Mapped[str] = mapped_column(ForeignKey('fp_projects.id'), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, primary_key=True)
    draft: Mapped[str] = mapped_column(Text)
    card: Mapped[dict] = mapped_column(JSONB)


class ModelCall(Base):
    __tablename__ = 'fp_calls'
    __table_args__ = (Index('ix_fp_calls_project_id_id', 'project_id', 'id'),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[str] = mapped_column(ForeignKey('fp_projects.id'))
    task: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(32))
    usage: Mapped[dict] = mapped_column(JSONB, default=dict)

# Register the additive domain without replacing the legacy ORM classes.
from sqlalchemy import UniqueConstraint as _UniqueConstraint
from app.domain_schema import register_domain as _register_domain
ModelCall.__table__.append_constraint(_UniqueConstraint('project_id', 'id', name='uq_fp_calls_project_id_id'))
domain_tables = _register_domain(Base.metadata)
from app.game.schema import register_game as _register_game
game_session_table = _register_game(Base.metadata)

from app.production.schema import register_production as _register_production
production_tables = _register_production(Base.metadata)
from app.production.media_schema import register_media as _register_media
production_tables.update(_register_media(Base.metadata))
from app.production.video_runtime_schema import register_video_runtime as _register_video_runtime
production_tables.update(_register_video_runtime(Base.metadata))
from app.production.inspection_schema import register_inspections as _register_inspections
production_tables.update(_register_inspections(Base.metadata))
from app.production.semantic_review_schema import register_semantic_reviews as _register_semantic_reviews
production_tables.update(_register_semantic_reviews(Base.metadata))
from app.production.editing_schema import register_editing as _register_editing
production_tables.update(_register_editing(Base.metadata))
from app.production.local_clip_schema import register_local_clips as _register_local_clips
production_tables.update(_register_local_clips(Base.metadata))
from app.assistant_schema import register_assistant as _register_assistant
assistant_tables = _register_assistant(Base.metadata)
from app.data_schema import register_data as _register_data
data_tables = _register_data(Base.metadata)
