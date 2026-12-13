"""Add creator tracking to score versions

Revision ID: 20261213_0002
Revises: 20261205_0001
"""
import sqlalchemy as sa
from alembic import op


revision = "20261213_0002"
down_revision = "20261205_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("score_versions", sa.Column("created_by", sa.Integer(), nullable=True))
    op.execute("UPDATE score_versions SET created_by = scores.user_id FROM scores WHERE score_versions.score_id = scores.id")
    op.alter_column("score_versions", "created_by", existing_type=sa.Integer(), nullable=False)


def downgrade() -> None:
    op.drop_column("score_versions", "created_by")
