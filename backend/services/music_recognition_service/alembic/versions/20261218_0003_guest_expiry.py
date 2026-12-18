"""add guest task expiry"""

from alembic import op
import sqlalchemy as sa


revision = "20261218_0003"
down_revision = "20261215_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("recognition_tasks", sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("recognition_tasks", "expires_at")
