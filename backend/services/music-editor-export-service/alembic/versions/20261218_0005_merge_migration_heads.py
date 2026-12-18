"""Merge editor migration heads.

Revision ID: 20261218_0005
Revises: 20261215_0004, 20261218_0004
"""
from typing import Sequence, Union


revision: str = "20261218_0005"
down_revision: Union[str, Sequence[str], None] = (
    "20261215_0004",
    "20261218_0004",
)
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
