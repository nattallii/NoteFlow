"""support guest recognition tasks"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "20261215_0002"
down_revision = "20261205_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("recognition_tasks", "user_id", existing_type=sa.Integer(), nullable=True)
    op.alter_column("recognition_tasks", "project_id", existing_type=postgresql.UUID(as_uuid=True), nullable=True)
    op.add_column("recognition_tasks", sa.Column("guest_session_id", sa.String(length=128), nullable=True))
    op.create_index("ix_recognition_tasks_guest_session_id", "recognition_tasks", ["guest_session_id"])


def downgrade() -> None:
    op.drop_index("ix_recognition_tasks_guest_session_id", table_name="recognition_tasks")
    op.drop_column("recognition_tasks", "guest_session_id")
    op.alter_column("recognition_tasks", "project_id", existing_type=postgresql.UUID(as_uuid=True), nullable=False)
    op.alter_column("recognition_tasks", "user_id", existing_type=sa.Integer(), nullable=False)
