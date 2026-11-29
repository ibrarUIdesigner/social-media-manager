"""ai model catalog, task routes, wider usage columns

Revision ID: 0012
Revises: 0011
Create Date: 2026-11-29 14:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0012'
down_revision: Union[str, Sequence[str], None] = '0011'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _ts() -> list:
    return [
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    ]


def upgrade() -> None:
    op.create_table(
        'ai_models',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('provider', sa.String(30), nullable=False),
        sa.Column('model_id', sa.String(160), nullable=False),
        sa.Column('label', sa.String(160), nullable=False),
        sa.Column('enabled', sa.Boolean(), nullable=False),
        sa.Column('allow_fallback', sa.Boolean(), nullable=False),
        sa.Column('price_in_per_mtok', sa.Float(), nullable=True),
        sa.Column('price_out_per_mtok', sa.Float(), nullable=True),
        *_ts(),
        sa.UniqueConstraint('provider', 'model_id'),
    )
    op.create_table(
        'ai_routes',
        sa.Column('task', sa.String(30), primary_key=True),
        sa.Column('model_ids', sa.JSON(), nullable=False),
        sa.Column('strategy', sa.String(12), nullable=False),
        sa.Column('fallback', sa.Boolean(), nullable=False),
        *_ts(),
    )
    with op.batch_alter_table('ai_usage') as b:
        b.alter_column('provider', existing_type=sa.String(20), type_=sa.String(30))
        b.alter_column('model', existing_type=sa.String(60), type_=sa.String(160))
        b.add_column(sa.Column('fallback_from', sa.String(300), nullable=False, server_default=''))


def downgrade() -> None:
    with op.batch_alter_table('ai_usage') as b:
        b.drop_column('fallback_from')
        b.alter_column('model', existing_type=sa.String(160), type_=sa.String(60))
        b.alter_column('provider', existing_type=sa.String(30), type_=sa.String(20))
    op.drop_table('ai_routes')
    op.drop_table('ai_models')
