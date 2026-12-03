"""Snapshot connection names onto transfer_jobs and allow SET NULL on delete

Revision ID: 0003_transfer_connection_snapshots
Revises: 0002_refresh_tokens
Create Date: 2026-12-03
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers
revision: str = "0003_transfer_connection_snapshots"
down_revision: Union[str, None] = "0002_refresh_tokens"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "transfer_jobs",
        sa.Column("source_connection_name", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "transfer_jobs",
        sa.Column("target_connection_name", sa.String(length=255), nullable=True),
    )

    op.execute(
        """
        UPDATE transfer_jobs
        SET source_connection_name = (
            SELECT name FROM database_connections
            WHERE database_connections.id = transfer_jobs.source_connection_id
        ),
        target_connection_name = (
            SELECT name FROM database_connections
            WHERE database_connections.id = transfer_jobs.target_connection_id
        )
        """
    )

    op.drop_constraint(
        "transfer_jobs_source_connection_id_fkey",
        "transfer_jobs",
        type_="foreignkey",
    )
    op.drop_constraint(
        "transfer_jobs_target_connection_id_fkey",
        "transfer_jobs",
        type_="foreignkey",
    )

    op.alter_column("transfer_jobs", "source_connection_id", nullable=True)
    op.alter_column("transfer_jobs", "target_connection_id", nullable=True)

    op.create_foreign_key(
        "transfer_jobs_source_connection_id_fkey",
        "transfer_jobs",
        "database_connections",
        ["source_connection_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_foreign_key(
        "transfer_jobs_target_connection_id_fkey",
        "transfer_jobs",
        "database_connections",
        ["target_connection_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint(
        "transfer_jobs_target_connection_id_fkey",
        "transfer_jobs",
        type_="foreignkey",
    )
    op.drop_constraint(
        "transfer_jobs_source_connection_id_fkey",
        "transfer_jobs",
        type_="foreignkey",
    )

    op.execute(
        "DELETE FROM transfer_jobs WHERE source_connection_id IS NULL OR target_connection_id IS NULL"
    )

    op.alter_column("transfer_jobs", "target_connection_id", nullable=False)
    op.alter_column("transfer_jobs", "source_connection_id", nullable=False)

    op.create_foreign_key(
        "transfer_jobs_source_connection_id_fkey",
        "transfer_jobs",
        "database_connections",
        ["source_connection_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_foreign_key(
        "transfer_jobs_target_connection_id_fkey",
        "transfer_jobs",
        "database_connections",
        ["target_connection_id"],
        ["id"],
        ondelete="CASCADE",
    )

    op.drop_column("transfer_jobs", "target_connection_name")
    op.drop_column("transfer_jobs", "source_connection_name")
