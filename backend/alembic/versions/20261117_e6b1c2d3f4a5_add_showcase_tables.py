"""add showcase tables

方案广场（帖子 + 点赞）、方案对决（对决 + 投票）与事故复盘库。

Revision ID: e6b1c2d3f4a5
Revises: d5a9e3b71c42
Create Date: 2026-11-17 16:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e6b1c2d3f4a5'
down_revision: Union[str, None] = 'd5a9e3b71c42'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'showcase_posts',
        sa.Column('id', sa.String(length=64), nullable=False),
        sa.Column('author_id', sa.String(length=64), nullable=False),
        sa.Column('title', sa.String(length=120), nullable=False),
        sa.Column('summary', sa.String(length=300), nullable=False),
        sa.Column('content', sa.Text(), nullable=False),
        sa.Column('category', sa.String(length=32), nullable=False),
        sa.Column('tags', sa.JSON(), nullable=False),
        sa.Column('like_count', sa.Integer(), nullable=False),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['author_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_showcase_posts_author_id', 'showcase_posts', ['author_id'])
    op.create_index(
        'ix_showcase_posts_category_created', 'showcase_posts', ['category', 'created_at']
    )

    op.create_table(
        'showcase_likes',
        sa.Column('post_id', sa.String(length=64), nullable=False),
        sa.Column('user_id', sa.String(length=64), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['post_id'], ['showcase_posts.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('post_id', 'user_id'),
    )

    op.create_table(
        'showcase_arena_matches',
        sa.Column('id', sa.String(length=64), nullable=False),
        sa.Column('title', sa.String(length=120), nullable=False),
        sa.Column('description', sa.String(length=300), nullable=False),
        sa.Column('category', sa.String(length=32), nullable=False),
        sa.Column('option_a_title', sa.String(length=80), nullable=False),
        sa.Column('option_a_detail', sa.String(length=200), nullable=False),
        sa.Column('option_b_title', sa.String(length=80), nullable=False),
        sa.Column('option_b_detail', sa.String(length=200), nullable=False),
        sa.Column('vote_a', sa.Integer(), nullable=False),
        sa.Column('vote_b', sa.Integer(), nullable=False),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(
        'ix_showcase_arena_status_created',
        'showcase_arena_matches',
        ['status', 'created_at'],
    )

    op.create_table(
        'showcase_arena_votes',
        sa.Column('match_id', sa.String(length=64), nullable=False),
        sa.Column('user_id', sa.String(length=64), nullable=False),
        sa.Column('side', sa.String(length=1), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ['match_id'], ['showcase_arena_matches.id'], ondelete='CASCADE'
        ),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('match_id', 'user_id'),
    )

    op.create_table(
        'crash_records',
        sa.Column('id', sa.String(length=64), nullable=False),
        sa.Column('author_id', sa.String(length=64), nullable=False),
        sa.Column('title', sa.String(length=120), nullable=False),
        sa.Column('aircraft', sa.String(length=64), nullable=False),
        sa.Column('cause_tag', sa.String(length=32), nullable=False),
        sa.Column('damage_level', sa.Integer(), nullable=False),
        sa.Column('loss_amount', sa.Integer(), nullable=False),
        sa.Column('description', sa.Text(), nullable=False),
        sa.Column('lesson', sa.String(length=300), nullable=True),
        sa.Column('log_name', sa.String(length=120), nullable=True),
        sa.Column('log_ref', sa.String(length=120), nullable=True),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['author_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_crash_records_author_id', 'crash_records', ['author_id'])
    op.create_index(
        'ix_crash_records_cause_created', 'crash_records', ['cause_tag', 'created_at']
    )


def downgrade() -> None:
    op.drop_index('ix_crash_records_cause_created', table_name='crash_records')
    op.drop_index('ix_crash_records_author_id', table_name='crash_records')
    op.drop_table('crash_records')
    op.drop_table('showcase_arena_votes')
    op.drop_index('ix_showcase_arena_status_created', table_name='showcase_arena_matches')
    op.drop_table('showcase_arena_matches')
    op.drop_table('showcase_likes')
    op.drop_index('ix_showcase_posts_category_created', table_name='showcase_posts')
    op.drop_index('ix_showcase_posts_author_id', table_name='showcase_posts')
    op.drop_table('showcase_posts')
