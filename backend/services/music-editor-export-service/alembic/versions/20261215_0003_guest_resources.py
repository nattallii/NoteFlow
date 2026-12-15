"""support guest scores and exports"""

from alembic import op
import sqlalchemy as sa


revision = "20261215_0003"
down_revision = "20261213_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("scores", "user_id", existing_type=sa.Integer(), nullable=True)
    op.add_column("scores", sa.Column("guest_session_id", sa.String(length=128), nullable=True))
    op.create_index("ix_scores_guest_session_id", "scores", ["guest_session_id"])
    op.alter_column("score_versions", "created_by", existing_type=sa.Integer(), nullable=True)
    op.alter_column("export_jobs", "user_id", existing_type=sa.Integer(), nullable=True)
    op.add_column("export_jobs", sa.Column("guest_session_id", sa.String(length=128), nullable=True))
    op.create_index("ix_export_jobs_guest_session_id", "export_jobs", ["guest_session_id"])


def downgrade() -> None:
    op.drop_index("ix_export_jobs_guest_session_id", table_name="export_jobs")
    op.drop_column("export_jobs", "guest_session_id")
    op.alter_column("export_jobs", "user_id", existing_type=sa.Integer(), nullable=False)
    op.alter_column("score_versions", "created_by", existing_type=sa.Integer(), nullable=False)
    op.drop_index("ix_scores_guest_session_id", table_name="scores")
    op.drop_column("scores", "guest_session_id")
    op.alter_column("scores", "user_id", existing_type=sa.Integer(), nullable=False)
