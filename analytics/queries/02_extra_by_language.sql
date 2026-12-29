SELECT dataset, method, language, SUM(route = 'human_review') AS unnecessary,
       COUNT(*) AS draft_targets, ROUND(AVG(route = 'human_review'), 4) AS extra_rate
FROM evaluations
WHERE expected_route <> 'human_review' AND language IS NOT NULL
GROUP BY dataset, method, language
ORDER BY dataset, method, language;
