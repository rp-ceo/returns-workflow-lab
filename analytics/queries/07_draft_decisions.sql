WITH versions AS (
    SELECT source, ticket_id, version - (event = 'draft_invalidated') AS draft_version,
           MAX(event = 'draft_approved') AS approved,
           MAX(event = 'draft_edited') AS edited,
           MAX(event = 'draft_invalidated') AS invalidated
    FROM events
    GROUP BY source, ticket_id, draft_version
    HAVING MAX(event = 'draft_prepared') = 1
)
SELECT source, COUNT(*) AS drafts, SUM(approved) AS ever_approved, SUM(edited) AS edited,
       SUM(invalidated) AS invalidated, ROUND(AVG(approved), 4) AS approval_rate,
       ROUND(AVG(edited), 4) AS edit_rate
FROM versions
GROUP BY source;
