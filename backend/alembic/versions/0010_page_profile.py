"""page/profile details on social accounts

Revision ID: 0010
Revises: 0009
Create Date: 2026-11-28 20:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0010'
down_revision: Union[str, Sequence[str], None] = '0009'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('social_accounts') as b:
        b.add_column(sa.Column('audience', sa.Text(), nullable=False, server_default=''))
        b.add_column(sa.Column('pillars', sa.JSON(), nullable=False, server_default='[]'))
        b.add_column(sa.Column('focus', sa.Text(), nullable=False, server_default=''))


def downgrade() -> None:
    with op.batch_alter_table('social_accounts') as b:
        b.drop_column('focus')
        b.drop_column('pillars')
        b.drop_column('audience')
