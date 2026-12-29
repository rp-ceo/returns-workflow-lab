WITH timeline AS (
    SELECT source, ticket_id, MAX(CASE WHEN event = 'ticket_created' THEN request_type END) AS category,
           MIN(CASE WHEN event = 'ticket_created' THEN occurred_at END) AS opened,
           MIN(CASE WHEN event = 'case_resolved' THEN occurred_at END) AS resolved
    FROM events
    WHERE source <> 'scripted'
    GROUP BY source, ticket_id
)
SELECT source, category, COUNT(*) AS opened_cases, COUNT(resolved) AS confirmed_receipts,
       ROUND(AVG((julianday(resolved) - julianday(opened)) * 1440), 2) AS minutes_to_receipt
FROM timeline
WHERE opened IS NOT NULL
GROUP BY source, category
ORDER BY source, category;
