"""persist OMR validation diagnostics"""

from alembic import op
import sqlalchemy as sa


revision = "20261215_0003"
down_revision = "20261215_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "recognition_results",
        sa.Column(
            "diagnostics",
            sa.JSON(),
            nullable=False,
            server_default=sa.text("'{}'"),
        ),
    )
    op.alter_column("recognition_results", "diagnostics", server_default=None)


def downgrade() -> None:
    op.drop_column("recognition_results", "diagnostics")
