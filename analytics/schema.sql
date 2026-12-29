CREATE TABLE evaluations (
    dataset TEXT NOT NULL, case_id TEXT NOT NULL, method TEXT NOT NULL,
    category TEXT NOT NULL, language TEXT, expected_route TEXT NOT NULL, route TEXT NOT NULL,
    expected_issue TEXT, issue TEXT, expected_team TEXT, team TEXT, detected_language TEXT,
    outcome TEXT NOT NULL,
    PRIMARY KEY(dataset, case_id, method)
);

CREATE TABLE events (
    event_id TEXT PRIMARY KEY, source TEXT NOT NULL, occurred_at TEXT NOT NULL,
    event TEXT NOT NULL, ticket_id TEXT NOT NULL, order_id TEXT, language TEXT, request_type TEXT,
    risk TEXT, route TEXT, team TEXT, version INTEGER NOT NULL, policy_version TEXT, routing_version TEXT,
    model TEXT, operator_action TEXT, previous_route TEXT, previous_team TEXT
);

CREATE INDEX event_history ON events(ticket_id,version,occurred_at);
