"""Initial HistoBoundary-X relational schema (MySQL & SQLite compatible).

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-31
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "slides",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("display_name", sa.String(255), nullable=False),
        sa.Column("dataset_id", sa.String(64), nullable=True),
        sa.Column("format", sa.String(32), nullable=False),
        sa.Column("organ", sa.String(64), nullable=True),
        sa.Column("stain", sa.String(32), nullable=False, server_default="H&E"),
        sa.Column("registered_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="uploaded"),
        sa.Column("source_type", sa.String(32), nullable=False, server_default="backend"),
        sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("storage_path", sa.String(512), nullable=True),
        sa.Column("sha256", sa.String(64), nullable=True),
        sa.Column("image_url", sa.String(512), nullable=True),
        sa.Column("thumbnail_url", sa.String(512), nullable=True),
        sa.Column("duplicate_of_slide_id", sa.String(64), nullable=True),
        sa.Column("metadata", sa.JSON(), nullable=False),
        sa.Column("available_layers", sa.JSON(), nullable=False),
    )
    op.create_index("ix_slides_sha256", "slides", ["sha256"])

    op.create_table(
        "jobs",
        sa.Column("job_id", sa.String(80), primary_key=True),
        sa.Column("type", sa.String(32), nullable=False, server_default="segmentation"),
        sa.Column("slide_id", sa.String(64), sa.ForeignKey("slides.id", ondelete="SET NULL"), nullable=True),
        sa.Column("experiment_id", sa.String(64), nullable=True),
        sa.Column("status", sa.String(32), nullable=False, server_default="queued"),
        sa.Column("stage", sa.String(512), nullable=False, server_default="Queued"),
        sa.Column("progress_pct", sa.Float(), nullable=False, server_default="0"),
        sa.Column("completed_units", sa.Integer(), nullable=True),
        sa.Column("total_units", sa.Integer(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("result_ref", sa.JSON(), nullable=True),
    )
    op.create_index("ix_jobs_status", "jobs", ["status"])
    op.create_index("ix_jobs_slide_id", "jobs", ["slide_id"])

    op.create_table(
        "experiments",
        sa.Column("experiment_id", sa.String(64), primary_key=True),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="queued"),
        sa.Column("job_id", sa.String(80), nullable=True),
        sa.Column("stage", sa.String(512), nullable=False, server_default="Registered"),
        sa.Column("progress_pct", sa.Float(), nullable=False, server_default="0"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("failure_reason", sa.Text(), nullable=True),
        sa.Column("provenance_label", sa.String(32), nullable=False, server_default="backend_measured"),
        sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("config", sa.JSON(), nullable=False),
        sa.Column("metrics", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "tile_results",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("job_id", sa.String(80), sa.ForeignKey("jobs.job_id", ondelete="CASCADE"), nullable=False),
        sa.Column("slide_id", sa.String(64), nullable=False),
        sa.Column("tile_id", sa.String(64), nullable=False),
        sa.Column("row_idx", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("col_idx", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("origin_x", sa.Integer(), nullable=False),
        sa.Column("origin_y", sa.Integer(), nullable=False),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="completed"),
        sa.Column("nuclei_count", sa.Integer(), nullable=True),
        sa.Column("latency_ms", sa.Float(), nullable=True),
        sa.Column("tissue_ratio", sa.Float(), nullable=True),
        sa.Column("instances_json", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_tile_results_job_id", "tile_results", ["job_id"])

    op.create_table(
        "reconciliation_artifacts",
        sa.Column("reconciliation_id", sa.String(80), primary_key=True),
        sa.Column("slide_id", sa.String(64), sa.ForeignKey("slides.id", ondelete="CASCADE"), nullable=False),
        sa.Column("strategy", sa.String(64), nullable=False),
        sa.Column("config_json", sa.JSON(), nullable=False),
        sa.Column("summary_json", sa.JSON(), nullable=False),
        sa.Column("candidates_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("reconciliation_artifacts")
    op.drop_table("tile_results")
    op.drop_table("experiments")
    op.drop_table("jobs")
    op.drop_table("slides")
