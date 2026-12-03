"""add study plan progress

按用户保存学习计划的勾选进度。

Revision ID: c4f8a1d62b73
Revises: b1c7d2e4f901
Create Date: 2026-11-02 23:50:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c4f8a1d62b73'
down_revision: Union[str, None] = 'b1c7d2e4f901'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'study_plan_progress',
        sa.Column('user_id', sa.String(length=64), nullable=False),
        sa.Column('completed', sa.JSON(), nullable=False),
        sa.Column('awarded', sa.JSON(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id'),
    )


def downgrade() -> None:
    op.drop_table('study_plan_progress')
