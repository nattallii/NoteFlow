"""allow exports of unsaved score drafts"""

from alembic import op
from sqlalchemy.dialects import postgresql


revision = "20261215_0004"
down_revision = "20261215_0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        "export_jobs",
        "version_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=True,
    )


def downgrade() -> None:
    op.execute(
        """
        UPDATE export_jobs
        SET version_id = (
            SELECT score_versions.id
            FROM score_versions
            WHERE score_versions.score_id = export_jobs.score_id
            ORDER BY score_versions.version_number DESC
            LIMIT 1
        )
        WHERE version_id IS NULL
        """
    )
    op.alter_column(
        "export_jobs",
        "version_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=False,
    )
