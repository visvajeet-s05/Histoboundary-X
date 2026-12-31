"""SQLAlchemy database engine, session management, and ORM models for HistoBoundary-X.

Supports MySQL (via PyMySQL) and SQLite fallback via HBX_DATABASE_URL.
Reads environment variables cleanly without hardcoding credentials in source code.
"""

from __future__ import annotations

import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Generator

from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    create_engine,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
    load_dotenv()
except Exception:
    pass


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _default_sqlite_url() -> str:
    data_dir = Path(os.getenv("HBX_DATA_DIR", "./data"))
    data_dir.mkdir(parents=True, exist_ok=True)
    db_path = (data_dir / "histoboundary_x.db").resolve()
    return f"sqlite:///{db_path.as_posix()}"


def resolve_database_url() -> str:
    configured = os.getenv("HBX_DATABASE_URL", "").strip()
    if configured:
        return configured
    return _default_sqlite_url()


class Base(DeclarativeBase):
    pass


class SlideRecord(Base):
    __tablename__ = "slides"

    id = Column(String(64), primary_key=True, index=True)
    filename = Column(String(255), nullable=False)
    display_name = Column(String(255), nullable=False)
    dataset_id = Column(String(64), nullable=True)
    format = Column(String(32), nullable=False)
    organ = Column(String(64), nullable=True)
    stain = Column(String(32), nullable=False, default="H&E")
    registered_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    status = Column(String(32), nullable=False, default="uploaded")
    source_type = Column(String(32), nullable=False, default="backend")
    is_demo = Column(Boolean, nullable=False, default=False)
    storage_path = Column(String(512), nullable=True)
    sha256 = Column(String(64), nullable=True, index=True)
    image_url = Column(String(512), nullable=True)
    thumbnail_url = Column(String(512), nullable=True)
    duplicate_of_slide_id = Column(String(64), nullable=True)
    metadata_json = Column("metadata", JSON, nullable=False, default=dict)
    available_layers = Column(JSON, nullable=False, default=dict)

    def to_api_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "filename": self.filename,
            "displayName": self.display_name,
            "datasetId": self.dataset_id,
            "format": self.format,
            "organ": self.organ,
            "stain": self.stain,
            "registeredAt": self.registered_at.isoformat() if self.registered_at else None,
            "status": self.status,
            "sourceType": self.source_type,
            "isDemo": self.is_demo,
            "imageUrl": self.image_url,
            "thumbnailUrl": self.thumbnail_url,
            "metadata": self.metadata_json or {},
            "duplicateOfSlideId": self.duplicate_of_slide_id,
            "availableLayers": self.available_layers or {},
        }


class JobRecord(Base):
    __tablename__ = "jobs"

    job_id = Column(String(80), primary_key=True, index=True)
    type = Column(String(32), nullable=False, default="segmentation")
    slide_id = Column(String(64), ForeignKey("slides.id", ondelete="SET NULL"), nullable=True, index=True)
    experiment_id = Column(String(64), nullable=True)
    status = Column(String(32), nullable=False, default="queued", index=True)
    stage = Column(String(512), nullable=False, default="Queued")
    progress_pct = Column(Float, nullable=False, default=0.0)
    completed_units = Column(Integer, nullable=True)
    total_units = Column(Integer, nullable=True)
    started_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    error_message = Column(Text, nullable=True)
    result_ref = Column(JSON, nullable=True)

    def to_api_dict(self) -> dict[str, Any]:
        return {
            "jobId": self.job_id,
            "type": self.type,
            "slideId": self.slide_id,
            "experimentId": self.experiment_id,
            "status": self.status,
            "stage": self.stage,
            "progressPct": round(float(self.progress_pct or 0), 1),
            "completedUnits": self.completed_units,
            "totalUnits": self.total_units,
            "startedAt": self.started_at.isoformat() if self.started_at else None,
            "endedAt": self.ended_at.isoformat() if self.ended_at else None,
            "errorMessage": self.error_message,
        }


class ExperimentRecord(Base):
    __tablename__ = "experiments"

    experiment_id = Column(String(64), primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    description = Column(Text, nullable=False, default="")
    status = Column(String(32), nullable=False, default="queued", index=True)
    job_id = Column(String(80), nullable=True)
    stage = Column(String(512), nullable=False, default="Registered")
    progress_pct = Column(Float, nullable=False, default=0.0)
    started_at = Column(DateTime(timezone=True), nullable=True)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    failure_reason = Column(Text, nullable=True)
    provenance_label = Column(String(32), nullable=False, default="backend_measured")
    is_demo = Column(Boolean, nullable=False, default=False)
    config_json = Column("config", JSON, nullable=False, default=dict)
    metrics_json = Column("metrics", JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    def to_api_dict(self) -> dict[str, Any]:
        return {
            "experimentId": self.experiment_id,
            "name": self.name,
            "description": self.description,
            "status": self.status,
            "jobId": self.job_id,
            "stage": self.stage,
            "progressPct": round(float(self.progress_pct or 0), 1),
            "startedAt": self.started_at.isoformat() if self.started_at else None,
            "endedAt": self.ended_at.isoformat() if self.ended_at else None,
            "failureReason": self.failure_reason,
            "provenanceLabel": self.provenance_label,
            "isDemo": self.is_demo,
            "config": self.config_json or {},
            "metrics": self.metrics_json,
        }


class TileResultRecord(Base):
    __tablename__ = "tile_results"

    id = Column(Integer, primary_key=True, autoincrement=True)
    job_id = Column(String(80), ForeignKey("jobs.job_id", ondelete="CASCADE"), nullable=False, index=True)
    slide_id = Column(String(64), nullable=False, index=True)
    tile_id = Column(String(64), nullable=False)
    row_idx = Column(Integer, nullable=False, default=0)
    col_idx = Column(Integer, nullable=False, default=0)
    origin_x = Column(Integer, nullable=False)
    origin_y = Column(Integer, nullable=False)
    width = Column(Integer, nullable=False)
    height = Column(Integer, nullable=False)
    status = Column(String(32), nullable=False, default="completed")
    nuclei_count = Column(Integer, nullable=True)
    latency_ms = Column(Float, nullable=True)
    tissue_ratio = Column(Float, nullable=True)
    instances_json = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class ReconciliationArtifactRecord(Base):
    __tablename__ = "reconciliation_artifacts"

    reconciliation_id = Column(String(80), primary_key=True, index=True)
    slide_id = Column(String(64), ForeignKey("slides.id", ondelete="CASCADE"), nullable=False, index=True)
    strategy = Column(String(64), nullable=False)
    config_json = Column(JSON, nullable=False, default=dict)
    summary_json = Column(JSON, nullable=False, default=dict)
    candidates_json = Column(JSON, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class DatabaseManager:
    """Lazy-initialized SQLAlchemy engine with MySQL primary & SQLite fallback."""

    def __init__(self) -> None:
        self.active_url: str = ""
        self.dialect: str = "uninitialized"
        self.fallback_reason: str | None = None
        self.engine = None
        self.SessionLocal: sessionmaker[Session] | None = None

    def initialize(self) -> None:
        preferred_url = resolve_database_url()
        connect_args = {"check_same_thread": False} if preferred_url.startswith("sqlite") else {}
        try:
            eng = create_engine(
                preferred_url,
                pool_pre_ping=True,
                future=True,
                connect_args=connect_args,
            )
            with eng.connect() as conn:
                conn.execute(text("SELECT 1"))
            Base.metadata.create_all(bind=eng)
            self.engine = eng
            self.active_url = preferred_url
            self.dialect = eng.dialect.name
            self.fallback_reason = None
        except Exception as exc:
            if preferred_url.startswith("sqlite"):
                raise
            fallback_url = _default_sqlite_url()
            eng = create_engine(
                fallback_url,
                pool_pre_ping=True,
                future=True,
                connect_args={"check_same_thread": False},
            )
            Base.metadata.create_all(bind=eng)
            self.engine = eng
            self.active_url = fallback_url
            self.dialect = eng.dialect.name
            self.fallback_reason = f"Preferred database unreachable ({exc.__class__.__name__}); using local SQLite."
        self.SessionLocal = sessionmaker(bind=self.engine, autoflush=False, autocommit=False, expire_on_commit=False)

    def get_session(self) -> Generator[Session, None, None]:
        if self.SessionLocal is None:
            self.initialize()
        assert self.SessionLocal is not None
        db = self.SessionLocal()
        try:
            yield db
        finally:
            db.close()

    def status_summary(self) -> dict[str, Any]:
        if self.engine is None:
            return {"available": False, "dialect": "uninitialized", "detail": "Not initialized"}
        try:
            with self.engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            label = f"SQLAlchemy ({self.dialect})"
            detail = self.fallback_reason or f"Connected via {self.dialect} · schema ready"
            return {"available": True, "dialect": self.dialect, "detail": detail, "name": label}
        except Exception as exc:
            return {"available": False, "dialect": self.dialect, "detail": str(exc)}


db_manager = DatabaseManager()
