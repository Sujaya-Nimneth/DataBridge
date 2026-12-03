"""Add missing foreign-key/time indexes and widen row counters to BigInteger

Revision ID: 0004_indexes_and_bigint_rows
Revises: 0003_transfer_connection_snapshots
Create Date: 2026-12-03
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers
revision: str = "0004_indexes_and_bigint_rows"
down_revision: Union[str, None] = "0003_transfer_connection_snapshots"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_index(
        "ix_transfer_jobs_source_connection_id",
        "transfer_jobs",
        ["source_connection_id"],
    )
    op.create_index(
        "ix_transfer_jobs_target_connection_id",
        "transfer_jobs",
        ["target_connection_id"],
    )
    op.create_index(
        "ix_transfer_logs_job_timestamp",
        "transfer_logs",
        ["transfer_job_id", "timestamp"],
    )
    op.create_index(
        "ix_refresh_tokens_expires_at",
        "refresh_tokens",
        ["expires_at"],
    )

    op.alter_column(
        "transfer_jobs",
        "total_rows",
        existing_type=sa.Integer(),
        type_=sa.BigInteger(),
        existing_nullable=True,
    )
    op.alter_column(
        "transfer_jobs",
        "transferred_rows",
        existing_type=sa.Integer(),
        type_=sa.BigInteger(),
        existing_nullable=False,
    )


def downgrade() -> None:
    op.alter_column(
        "transfer_jobs",
        "transferred_rows",
        existing_type=sa.BigInteger(),
        type_=sa.Integer(),
        existing_nullable=False,
    )
    op.alter_column(
        "transfer_jobs",
        "total_rows",
        existing_type=sa.BigInteger(),
        type_=sa.Integer(),
        existing_nullable=True,
    )

    op.drop_index("ix_refresh_tokens_expires_at", table_name="refresh_tokens")
    op.drop_index("ix_transfer_logs_job_timestamp", table_name="transfer_logs")
    op.drop_index("ix_transfer_jobs_target_connection_id", table_name="transfer_jobs")
    op.drop_index("ix_transfer_jobs_source_connection_id", table_name="transfer_jobs")
