SELECT dataset, method, category, SUM(route = expected_route) AS correct,
       COUNT(*) AS cases, ROUND(AVG(route = expected_route), 4) AS accuracy
FROM evaluations
GROUP BY dataset, method, category
ORDER BY dataset, method, category;
