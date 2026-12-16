"""Allow authenticated uploads without a project."""

from alembic import op
import sqlalchemy as sa

revision = "20261217_0003"
down_revision = "20261215_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("uploaded_files", sa.Column("user_id", sa.Integer(), nullable=True))
    op.alter_column("uploaded_files", "project_id", existing_type=sa.UUID(), nullable=True)
    op.create_index("ix_uploaded_files_user_id", "uploaded_files", ["user_id"])
    op.create_check_constraint(
        "ck_uploaded_files_owner",
        "uploaded_files",
        "(project_id IS NOT NULL AND user_id IS NULL) OR (project_id IS NULL AND user_id IS NOT NULL)",
    )


def downgrade() -> None:
    op.drop_constraint("ck_uploaded_files_owner", "uploaded_files", type_="check")
    op.drop_index("ix_uploaded_files_user_id", table_name="uploaded_files")
    op.alter_column("uploaded_files", "project_id", existing_type=sa.UUID(), nullable=False)
    op.drop_column("uploaded_files", "user_id")
