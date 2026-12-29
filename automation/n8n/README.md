# Return triage with n8n

[Download the workflow](returns-triage.json). It submits two fictional requests to a local Second Turn desk and records which queue should receive each open case. The workflow starts manually. It needs no API key and sends no customer messages.

## Run it locally

Start the desk from the repository root.

```sh
python3 launch_demo.py
```

With n8n installed on the same machine, import the JSON through the n8n editor, or use the CLI in a second terminal.

```sh
n8n import:workflow --input=automation/n8n/returns-triage.json
n8n execute --id=ReturnOpsTriage --rawOutput
```

The HTTP nodes use `127.0.0.1:8765`. In a container, loopback refers to that container. Keep this unauthenticated demo on the same machine.

| Ticket | Order | First destination |
| --- | --- | --- |
| N8N-RETURN-001 | ORD-1001 · €79 | Draft approval |
| N8N-REVIEW-001 | ORD-1004 · €299 | Exceptions |

The store requires a person to check orders above €150. The Python service stores each decision. n8n reads the current state from `/api/process` and submits the open destination to `/api/dispatch`. The server verifies the attempt, revision and destination before writing a receipt. The queues are local records.

Running the same input twice reuses the receipt. Hold the first draft in the desk, mark the second request reviewed and run again. The first request now goes to exceptions and the completed decision is skipped.

## Verify with an isolated database

```sh
python3 tests/n8n_check.py --binary n8n
```

This imports the workflow into a temporary n8n profile, starts local HTTP services and checks all three executions. Tested with n8n 2.44.6 and Node.js 24.
