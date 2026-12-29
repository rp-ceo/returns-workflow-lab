SELECT source, COUNT(*) AS material_replies,
       SUM(previous_route <> route) AS changed_route,
       SUM(previous_team IS NOT team) AS changed_team,
       ROUND(AVG(previous_route <> route OR previous_team IS NOT team), 4) AS change_rate
FROM events
WHERE event = 'followup_decided' AND previous_route IS NOT NULL
GROUP BY source;
