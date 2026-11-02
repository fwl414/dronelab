"""add knowledge links

故障排查链：现象 → 原因 → 处置 的有向边。
只存单向边，查询时双向展开。

Revision ID: b1c7d2e4f901
Revises: a867e74faf65
Create Date: 2026-11-02 23:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b1c7d2e4f901'
down_revision: Union[str, None] = 'a867e74faf65'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'knowledge_links',
        sa.Column('id', sa.String(length=64), nullable=False),
        sa.Column('from_id', sa.String(length=64), nullable=False),
        sa.Column('to_id', sa.String(length=64), nullable=False),
        sa.Column('relation', sa.String(length=32), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['from_id'], ['knowledge_nodes.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['to_id'], ['knowledge_nodes.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('from_id', 'to_id', 'relation', name='uq_knowledge_links_edge'),
    )
    with op.batch_alter_table('knowledge_links', schema=None) as batch_op:
        batch_op.create_index('ix_knowledge_links_from', ['from_id'], unique=False)
        batch_op.create_index('ix_knowledge_links_to', ['to_id'], unique=False)


def downgrade() -> None:
    with op.batch_alter_table('knowledge_links', schema=None) as batch_op:
        batch_op.drop_index('ix_knowledge_links_to')
        batch_op.drop_index('ix_knowledge_links_from')
    op.drop_table('knowledge_links')
