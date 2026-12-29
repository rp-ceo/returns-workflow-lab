# What happened after a shopper replied?

Two tables answer different questions. **evaluations** compares decisions with synthetic labels. **events** reconstructs what happened in a local inbox. A label match tells us nothing about how long a person took or whether a parcel arrived.

## Reproduce

Run from the project root with Python and SQLite. Each command replaces the reports in its own output directory.

```sh
python3 -m analytics.report
python3 -m analytics.export --out runtime/labels
python3 -m analytics.export --demo --out runtime/scripted
python3 -m analytics.export --db runtime/runs.sqlite3 --out runtime/local
```

The last command requires a desk database created by `python3 launch_demo.py`. It opens the database read-only. Browser sessions stay in the tab and are never collected. The first export has labels only. The second runs a four-ticket script against the real workflow in a temporary store. **All [example outputs](examples/) use the scripted setting.** Keep local exports private.

Each export writes `metrics.sqlite` and ten CSVs. A header with no data rows means there are no observations. To explore one question with a SQLite shell, run

```sh
sqlite3 -header -column runtime/scripted/metrics.sqlite < analytics/queries/03_review_recall.sql
```

Without the shell, inspect `runtime/scripted/03_review_recall.csv`. The [exporter](export.py) executes the same SQL.

## Ten product questions

| Question | Calculation and use |
| --- | --- |
| [01 Where is the route wrong?](queries/01_route_by_group.sql) | Exact route matches / cases by suite, method and labelled case group. Group names are local to each suite. |
| [02 Does one language get more extra reviews?](queries/02_extra_by_language.sql) | Investigations / expected drafts with a language label. Compare denominators and case mix before changing thresholds. |
| [03 Are risky cases slipping through?](queries/03_review_recall.sql) | Required investigations caught / all required investigations. Inspect every miss. |
| [04 Did the right team receive it?](queries/04_specialists.sql) | Correct destinations / cases with a specified specialist. A missing prediction also fails. A correct hold can go to the wrong team. |
| [05 Which fixes deserve attention?](queries/05_failure_types.sql) | Count and share of error flags by type. One case can contribute multiple flags. Historical route-only snapshots cannot support every comparison. |
| [06 Do follow-ups change decisions?](queries/06_changes.sql) | Route or team changes / material follow-up decisions. Retry attempts and acknowledgements are excluded. |
| [07 Do operators use drafts?](queries/07_draft_decisions.sql) | Versions ever approved, edited or superseded / versions with a draft. An edited version may also be approved. A version can be invalidated later. |
| [08 How long until verified receipt?](queries/08_time_to_receipt.sql) | Mean elapsed minutes to the first receipt per initial category, with both open and confirmed counts. Scripted timestamps are excluded. This is a narrow physical outcome. |
| [09 Where does work land?](queries/09_workload.sql) | Unique cases, drafts, investigations and saved staff actions by team. A ticket can visit multiple teams. Time and individual productivity are unknown. |
| [10 Do shoppers come back?](queries/10_repeat_contact.sql) | Tickets reopened, with a second message or with a material reply, divided by started tickets. A thank-you counts only as a message. Separate threads and a seven-day outcome require merchant data. |

## Data dictionary

See the [schema](schema.sql) and [evaluation labels](../docs/verification.md). A row in `evaluations` is one `dataset, case_id, method` triple. `category` is a scenario group. `language` is the reference language. `route`, `issue`, `team` and `detected_language` are predictions. `expected_*` columns store labels where available. `outcome` is correct, missed review, extra review or wrong draft. Null means unlabelled or unavailable. A historical method ID names the saved revision.

A row in `events` describes one occurrence. `source` is scripted or local. Event, ticket and order IDs are pseudonyms with a fresh salt per export. Join within one export only. `occurred_at` comes from a saved attempt or operator event. Multiple derived steps may have the same timestamp. They cannot measure inference latency. `version` is the processing attempt. `language` and `request_type` come from extraction. `risk` is the issue on a held case. `route` and `team` are the processing decision before later manual actions. `previous_route` and `previous_team` enable version comparison. `model`, `policy_version` and `routing_version` describe the engine when available. `operator_action` records the action code. There are no message bodies, email addresses, notes or draft texts in the export.

## Event definitions

- `ticket_created` opens the first processing attempt. `customer_message` records the initial message and each accepted reply. An `acknowledgement` leaves the attempt intact. A `followup_decided` event means substantive content caused reassessment.
- `intent_classified` requires an extraction. `policy_evaluated` records reaching the return-window check. `decision_recorded` closes an attempt even when extraction or a lookup failed.
- `draft_prepared` means a usable draft existed. `draft_edited` requires a saved text change. `draft_approved` is internal approval. `draft_invalidated` occurs on a replacement attempt and refers to the preceding draft version. Manual holds are counted separately.
- `investigation_requested` means no draft at decision time. `specialist_assigned` requires a destination other than general support. A routing event alone cannot prove anyone read the case.
- `operator_action` records a saved review. The specific event can be `case_held`, `draft_released`, `case_reviewed`, `case_reopened` or `draft_approved`. Only a verified warehouse receipt creates `case_resolved` in this demonstration.

The [pilot](../docs/pilot.md) needs independently adjudicated decisions, assignment, staff activity, a real response timestamp, costs, cross-thread linking and complete follow-up windows. The demo database cannot measure those outcomes.
