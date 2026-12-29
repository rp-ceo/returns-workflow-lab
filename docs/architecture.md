# One policy, two ways to run it

A shopper says the boots are too big. The store has enough information to draft a conditional return reply. A second message reports that the sole split. Keeping the old approval control alive would put an operator one click away from making a mistake.

## Execution paths

| Path | What runs | State and boundaries |
| --- | --- | --- |
| Overview and playground | JavaScript phrase rules, example matcher, issue checks, order and policy logic, compact neural writer | Fictional orders in the tab. No account, API key or required external model. |
| Browser inbox | [Worker](../pages/worker.js) loads Python through Pyodide on demand and calls the same workflow as the local desk | SQLite in browser memory. Edits disappear on reload. The worker handles the more expensive queue and history tasks. |
| Local desk | [HTTP handler](../app.py) → [workflow](../workflow.py) → [operations](../operations.py) | Loopback HTTP, persistent SQLite under `runtime/`, synthetic [order service](../shop_api.py). Use only fictional data. |
| Offline HTML | Same static case study and desk, bundled by [offline.py](../pages/offline.py) | A single file contains the compact writer, example library, Python runtime and fictional orders. External links and optional remote resources still require a connection. |

The two readers serve a specific trade-off. A shopper can try a phrase immediately without booting Python. An operator needs history, review rules and atomic writes. The [parity generator](../pages/parity.py) builds reference cases so changes to either reader can be checked. Independently implemented branches can still drift on untested language.

## From text to a controlled action

1. **Interpret.** [Intent matching](../intent.py) normalises accents, strips order tokens and compares sets of character fragments against labelled examples. The gap to the next class matters. A close tie gives insufficient evidence.
2. **Find exceptions.** [Signals](../signals.py) and [routing](../routing.py) inspect clauses for risks, assignment and contradictions. A return intent and a billing dispute can both be true. The latter blocks a routine reply.
3. **Check facts.** The [policy path](policy.md) can stop before order lookup. When a return is possible, verify a single reference, matching email, delivery, age, region and value. The trace distinguishes a skipped check from a passed one.
4. **Produce wording.** In the browser a token tagger suggests an item and a GRU decodes a constrained draft. [Generation](../training/README.md) has no permission to update an order. The local routing service also has deterministic templates. An acknowledgement on a blocked conversation is separate from a draft eligible for approval.
5. **Re-evaluate.** A material reply creates a new attempt. Transfer from the playground preserves conversation order. The inbox computes its own decision. Approval requires the current attempt and revision. The [review rules](../decisions.py) constrain staff actions.
6. **Measure.** [Reports](../analytics/README.md) distinguish expected route, predicted owner, edited drafts, decisions and receipt events. Text quality needs its own human rubric.

## Why use a small classifier?

Fixed phrases cover explicit requests with little runtime cost. Similarity helps with spelling and varied phrasing. On the original 32-case comparison the classifier and checked Qwen each matched 30 routes. Their errors differed. A more expensive live model has no demonstrated route advantage here. The compact writer is easy to run locally, but it has a narrow vocabulary and can repeat training wording. See [evaluation](verification.md).

## Storage and recovery

The store retains the latest result and versioned attempts. A staff event includes a stable ID and a payload fingerprint. The process checks the expected attempt and review revision inside a write transaction. A replay of the same event can reuse its receipt. A conflicting payload or stale version fails. An acknowledgement can add history without replacing the decision. Reviewing an investigation and verifying physical receipt are distinct transitions.

A per-ticket lock serialises work within one process. A crash or a second process can repeat an external lookup. A merchant integration would need durable jobs, per-tenant event IDs, authenticated staff, idempotent remote writes, reconciliation and a visible kill switch. The [n8n example](../automation/n8n/README.md) records local dispatches. No real helpdesk is connected.

## Optional paths

The [draft gateway](../gateway/README.md) is a separate server deployment and is disabled in the default build. Browser-native language models can help when available. A larger opt-in local writer requires a substantial download. Saved Qwen extracts are confined to the evaluation. The [pilot](pilot.md) defines what must be in place before real data or external actions could be considered.

## Moving a conversation into the inbox

The browser passes the original ticket and replies to one worker operation. The [transfer](../pages/handoff.py) replays those events into an isolated store and inserts the completed history in a single SQLite transaction. A failed replay leaves no intermediate approvable draft. A repeated transfer with the same ticket and content returns the saved case. Reusing the identifier for different content conflicts. This import is internal to the demo worker. It adds no public endpoint.
