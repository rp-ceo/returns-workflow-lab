SELECT dataset, method, SUM(route = 'human_review') AS caught,
       COUNT(*) AS mandatory, SUM(route <> 'human_review') AS missed,
       ROUND(AVG(route = 'human_review'), 4) AS recall
FROM evaluations
WHERE expected_route = 'human_review'
GROUP BY dataset, method
ORDER BY dataset, method;
