"""content planner: page snapshots, analyses, plans and plan items

Revision ID: 0011
Revises: 0010
Create Date: 2026-11-29 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0011'
down_revision: Union[str, Sequence[str], None] = '0010'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _ts() -> list:
    return [
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    ]



def upgrade() -> None:
    op.create_table(
        'page_snapshots',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('workspace_id', sa.String(36), sa.ForeignKey('workspaces.id'), nullable=False, index=True),
        sa.Column('social_account_id', sa.String(36), sa.ForeignKey('social_accounts.id'), nullable=False, unique=True),
        sa.Column('fetched_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('about', sa.Text(), nullable=False),
        sa.Column('description', sa.Text(), nullable=False),
        sa.Column('category', sa.String(160), nullable=False),
        sa.Column('posts', sa.JSON(), nullable=False),
        sa.Column('manual_posts', sa.JSON(), nullable=False),
        sa.Column('unavailable_reason', sa.String(24), nullable=False),
        sa.Column('detail', sa.Text(), nullable=False),
        *_ts(),
    )
    op.create_table(
        'page_analyses',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('workspace_id', sa.String(36), sa.ForeignKey('workspaces.id'), nullable=False, index=True),
        sa.Column('social_account_id', sa.String(36), sa.ForeignKey('social_accounts.id'), nullable=False, index=True),
        sa.Column('result', sa.JSON(), nullable=False),
        sa.Column('sample', sa.JSON(), nullable=False),
        sa.Column('model', sa.String(80), nullable=True),
        *_ts(),
    )
    op.create_table(
        'content_plans',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('workspace_id', sa.String(36), sa.ForeignKey('workspaces.id'), nullable=False, index=True),
        sa.Column('social_account_id', sa.String(36), sa.ForeignKey('social_accounts.id'), nullable=False, index=True),
        sa.Column('analysis_id', sa.String(36), sa.ForeignKey('page_analyses.id'), nullable=True),
        sa.Column('period', sa.String(8), nullable=False),
        sa.Column('start_date', sa.String(10), nullable=False),
        sa.Column('posts_per_week', sa.Integer(), nullable=False),
        sa.Column('focus', sa.Text(), nullable=False),
        sa.Column('status', sa.String(10), nullable=False),
        sa.Column('model', sa.String(80), nullable=True),
        *_ts(),
    )
    op.create_table(
        'plan_items',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('plan_id', sa.String(36), sa.ForeignKey('content_plans.id'), nullable=False, index=True),
        sa.Column('workspace_id', sa.String(36), sa.ForeignKey('workspaces.id'), nullable=False, index=True),
        sa.Column('social_account_id', sa.String(36), sa.ForeignKey('social_accounts.id'), nullable=False, index=True),
        sa.Column('position', sa.Integer(), nullable=False),
        sa.Column('scheduled_for', sa.DateTime(timezone=True), nullable=False),
        sa.Column('time_note', sa.String(160), nullable=False),
        sa.Column('pillar', sa.String(120), nullable=False),
        sa.Column('format', sa.String(24), nullable=False),
        sa.Column('title', sa.String(200), nullable=False),
        sa.Column('brief', sa.Text(), nullable=False),
        sa.Column('caption', sa.Text(), nullable=False),
        sa.Column('description', sa.Text(), nullable=False),
        sa.Column('rationale', sa.Text(), nullable=False),
        sa.Column('flags', sa.JSON(), nullable=False),
        sa.Column('similar_to', sa.Text(), nullable=False),
        sa.Column('status', sa.String(12), nullable=False),
        sa.Column('content_item_id', sa.String(36), sa.ForeignKey('content_items.id'), nullable=True),
        *_ts(),
    )


def downgrade() -> None:
    op.drop_table('plan_items')
    op.drop_table('content_plans')
    op.drop_table('page_analyses')
    op.drop_table('page_snapshots')
