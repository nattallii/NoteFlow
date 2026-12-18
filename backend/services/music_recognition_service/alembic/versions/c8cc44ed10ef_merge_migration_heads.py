"""merge migration heads

Revision ID: c8cc44ed10ef
Revises: 20261215_0003, 20261218_0003
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c8cc44ed10ef'
down_revision: Union[str, Sequence[str], None] = ('20261215_0003', '20261218_0003')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
