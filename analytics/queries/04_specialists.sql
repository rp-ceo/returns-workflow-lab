SELECT dataset, method, expected_team, SUM(team IS expected_team) AS correct,
       COUNT(*) AS labelled, ROUND(AVG(team IS expected_team), 4) AS accuracy
FROM evaluations
WHERE expected_team IS NOT NULL
GROUP BY dataset, method, expected_team
ORDER BY dataset, method, expected_team;
