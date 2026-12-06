"""a completed review whose latest totals skip a card agent becomes intermediate, so it can be
rescanned once the skipped statements are loaded

Revision ID: 0008
Revises: 0007
"""

from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None

# Every status change is also a review.status event in the review's log, stamped with its time in
# the form the event sink writes (ISO 8601 to the second, UTC offset).
_MOVE = """
WITH latest_totals AS (
    SELECT DISTINCT ON (e.review_id) e.review_id, e.data
    FROM review_events e JOIN reviews r ON r.id = e.review_id
    WHERE e.type = 'review.totals' AND r.status = '{before}'
    ORDER BY e.review_id, e.seq DESC
), moved AS (
    UPDATE reviews SET status = '{after}'
    WHERE id IN (
        SELECT review_id FROM latest_totals
        WHERE jsonb_array_length(data -> 'skipped') {skipped}
    )
    RETURNING id
)
INSERT INTO review_events (review_id, seq, type, data)
SELECT
    moved.id,
    (SELECT max(seq) + 1 FROM review_events WHERE review_id = moved.id),
    'review.status',
    jsonb_build_object(
        'status', '{after}',
        'at', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"+00:00"')
    )
FROM moved
"""


def upgrade() -> None:
    op.execute(_MOVE.format(before="completed", after="intermediate", skipped="> 0"))


def downgrade() -> None:
    op.execute(_MOVE.format(before="intermediate", after="completed", skipped=">= 0"))
