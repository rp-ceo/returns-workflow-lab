# Local HTTP API

Start `python3 launch_demo.py`. The desk and example below use `http://127.0.0.1:8765`. The shop fixture runs on a second local port. These endpoints are unauthenticated and intended for fictional data on loopback only. The static site runs a worker in the browser and offers no public HTTP API.

## Reproduce a stale approval

With an unused ticket ID, send the following from a second terminal. All three use the same case. To repeat from scratch use a fresh ticket ID and event IDs throughout.

```sh
curl -sS http://127.0.0.1:8765/api/process \
  -H 'Content-Type: application/json' \
  -d '{"mode":"demo","ticket":{"ticket_id":"GUIDE-01","order_id":"ORD-1001","sender_email":"alex@example.com","message":"Can I return my boots? They are too big."}}'
```

Selected response fields

```json
{"attempt":1,"route":"return_instructions_draft","owner":"Customer support"}
```

A new customer message arrives while the draft is open.

```sh
curl -sS http://127.0.0.1:8765/api/followup \
  -H 'Content-Type: application/json' \
  -d '{"mode":"demo","ticket_id":"GUIDE-01","event_id":"guide-msg-01","expected_attempt":1,"expected_revision":0,"message":"Actually the sole has split."}'
```

Selected response fields

```json
{"attempt":2,"route":"human_review","owner":"Claims","draft":null}
```

Try to approve version 1.

```sh
curl -isS http://127.0.0.1:8765/api/review \
  -H 'Content-Type: application/json' \
  -d '{"mode":"demo","ticket_id":"GUIDE-01","event_id":"guide-review-01","expected_attempt":1,"expected_revision":0,"action":"approve_draft"}'
```

Expect HTTP 409. Reload the case and investigate the damage. Never substitute a newer attempt number into the old approval. Replay the identical second request to check that it reuses the result. A different body with the same event ID conflicts.

## Endpoints

| Method and path | Purpose |
| --- | --- |
| GET `/api/state` | Queue, examples, policy, model availability and dispatch receipts |
| GET `/api/evaluation` · GET `/api/workflow` | Synthetic scorecards and the n8n workflow definition |
| POST `/api/process` | Process `ticket` in `demo` mode. Identical inputs reuse a saved case. Changed content requires a follow-up. |
| POST `/api/demo` | Process the original batch of fixtures. |
| POST `/api/queue` · POST `/api/case` | Read a page of the inbox, or supply `mode` and `ticket_id` for the current case. |
| POST `/api/followup` · POST `/api/reprocess` | Append a shopper's message, or retry an eligible processing failure. Use the original sender. |
| POST `/api/review` | Save `approve_draft`, `hold`, `release`, `mark_reviewed`, `reopen` or `verify_receipt` if allowed for the current state. |
| POST `/api/dispatch` | Accept an n8n dispatch only for the destination of the current open decision. |
| POST `/api/preview` | Supply a numeric `limit` to preview the order-value check. The policy is unchanged. |

POST bodies must be JSON objects between 1 and 12,000 bytes. For event writes send `mode`, `ticket_id`, a stable `event_id` of 8–120 alphanumeric, hyphen or underscore characters, `expected_attempt` and `expected_revision`. A new attempt starts at revision zero. Never use one event ID for two business actions.

## Error handling

- 400 covers invalid input, unavailable live mode and actions disallowed for the current state. 403 covers a conflicting Origin header. 415 covers an unsupported content type. Unknown paths return 404.
- 409 means the operation conflicts with a saved action. Re-read and reconcile. On transport uncertainty, retry an identical event rather than recording a second action.
- A successful HTTP response can still contain `human_review`. A failed extraction or unavailable order service produces a held case with a reason. Check the returned route and owner before dispatch.
- On unexpected server errors keep the draft blocked and inspect the local state. The [workflow example](../automation/n8n/README.md) covers replay and changed destinations.

See [handler](../app.py), [version checks](../operations.py) and [action transitions](../decisions.py). No approval sends a message.
