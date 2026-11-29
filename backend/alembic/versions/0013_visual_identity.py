"""visual identity on brand and pages

Revision ID: 0013
Revises: 0012
Create Date: 2026-11-29 18:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0013'
down_revision: Union[str, Sequence[str], None] = '0012'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('brand_profiles') as b:
        b.add_column(sa.Column('visual_style', sa.Text(), nullable=False, server_default=''))
        b.add_column(sa.Column('brand_colors', sa.JSON(), nullable=False, server_default='[]'))
    with op.batch_alter_table('social_accounts') as b:
        b.add_column(sa.Column('visual_style', sa.Text(), nullable=False, server_default=''))
        b.add_column(sa.Column('brand_colors', sa.JSON(), nullable=False, server_default='[]'))


def downgrade() -> None:
    with op.batch_alter_table('social_accounts') as b:
        b.drop_column('brand_colors')
        b.drop_column('visual_style')
    with op.batch_alter_table('brand_profiles') as b:
        b.drop_column('brand_colors')
        b.drop_column('visual_style')
