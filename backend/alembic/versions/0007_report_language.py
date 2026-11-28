"""key each remembered report by its language too, so a review read in Hebrew and in English
asks the model once per language

Revision ID: 0007
Revises: 0006
"""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Every report remembered so far was written in English.
    op.add_column(
        "report_memory",
        sa.Column("language", sa.Text(), server_default="en", nullable=False),
    )
    op.alter_column("report_memory", "language", server_default=None)
    op.drop_constraint("report_memory_pkey", "report_memory", type_="primary")
    op.create_primary_key(
        "report_memory_pkey", "report_memory", ["user_id", "prompt_digest", "language"]
    )


def downgrade() -> None:
    op.execute("DELETE FROM report_memory WHERE language <> 'en'")
    op.drop_constraint("report_memory_pkey", "report_memory", type_="primary")
    op.create_primary_key("report_memory_pkey", "report_memory", ["user_id", "prompt_digest"])
    op.drop_column("report_memory", "language")
