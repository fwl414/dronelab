"""add community entry node key

社区题目可绑定知识库节点，作答后回链到对应知识点。

Revision ID: d5a9e3b71c42
Revises: c4f8a1d62b73
Create Date: 2026-11-04 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd5a9e3b71c42'
down_revision: Union[str, None] = 'c4f8a1d62b73'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'community_entries',
        sa.Column('node_key', sa.String(length=120), nullable=True),
    )


def downgrade() -> None:
    op.drop_column('community_entries', 'node_key')
