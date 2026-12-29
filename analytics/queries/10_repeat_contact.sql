WITH conversations AS (
    SELECT source, ticket_id, MAX(event = 'case_reopened') AS reopened,
           SUM(event = 'customer_message') AS messages, MAX(event = 'followup_decided') AS material_reply
    FROM events
    GROUP BY source, ticket_id
    HAVING MAX(event = 'ticket_created') = 1
)
SELECT source, COUNT(*) AS tickets, SUM(reopened) AS reopened,
       SUM(messages > 1) AS same_thread_repeat, SUM(material_reply) AS material_repeat,
       ROUND(AVG(reopened), 4) AS reopen_rate, ROUND(AVG(messages > 1), 4) AS same_thread_rate
FROM conversations
GROUP BY source;
