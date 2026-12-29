WITH errors AS (
    SELECT dataset, method, outcome AS failure FROM evaluations WHERE outcome <> 'correct'
    UNION ALL
    SELECT dataset, method, 'wrong_team' FROM evaluations WHERE expected_team IS NOT NULL AND expected_team IS NOT team
    UNION ALL
    SELECT dataset, method, 'wrong_issue' FROM evaluations WHERE expected_issue IS NOT NULL AND expected_issue IS NOT issue
       AND method IN ('classifier','rules','qwen','35254db')
    UNION ALL
    SELECT dataset, method, 'wrong_language' FROM evaluations
    WHERE language IS NOT NULL AND language IS NOT detected_language
       AND method IN ('classifier','rules','qwen','35254db')
)
SELECT dataset, method, failure, COUNT(*) AS error_flags,
       ROUND(1.0 * COUNT(*) / SUM(COUNT(*)) OVER (PARTITION BY dataset, method), 4) AS flag_share
FROM errors
GROUP BY dataset, method, failure
ORDER BY dataset, method, error_flags DESC;
