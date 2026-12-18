"""add guest score expiry"""

from alembic import op
import sqlalchemy as sa


revision = "20261218_0004"
down_revision = "20261215_0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("scores", sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("scores", "expires_at")
