SELECT source, team, COUNT(DISTINCT ticket_id) AS distinct_tickets,
       SUM(event = 'draft_prepared') AS drafts, SUM(event = 'investigation_requested') AS investigations,
       SUM(event = 'operator_action') AS saved_actions
FROM events
GROUP BY source, team
ORDER BY source, team;
