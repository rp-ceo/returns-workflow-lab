# Should a store use assisted returns?

**Decision owner** — the support operations lead for one store. Start with English and Spanish return and tracking requests. Keep identity questions, faults and disputed payments with a specialist. A person approves each outgoing reply.

## What changes for a support team

Today’s assumed baseline is a person reading the request, finding the order, checking the return policy and writing the reply. Verify this with the store first. If the helpdesk already offers macros or automatic lookups, use that workflow as the control.

Second Turn can prefill the order context, point to a concern and prepare a first draft. Reviewing a wrong answer takes time. So does re-opening a case because the first answer missed part of the message. Count both against the benefit.

## A worked example

All inputs below are assumptions. Replace them in **Pilot** with observed values before making a budget decision.

| Monthly inputs | Value |
| --- | ---: |
| Incoming requests | 1,200 |
| Share with usable drafts | 50% |
| Staff time per usable case, manual → assisted | 6 → 2 minutes |
| Additional contacts per 100 assisted cases | 5 |
| Time per repeat contact | 10 minutes |
| Staff cost per hour | €24 |
| Tools, monitoring, training and allocated setup cost | €140 |

600 usable drafts save 40 staff hours before rework. Thirty extra contacts take five hours, leaving **35 hours**. At €24 per hour this represents €840 of capacity, or **€700 after operating costs**. The example breaks even at 100 usable drafts. If the extra contact rate reaches 60%, the same workflow adds 20 hours of work.

This example assumes exception handling takes the same time in both groups. The pilot must measure actual staff time across all assigned cases, including unused drafts. Report cash savings only if invoices, overtime or paid hours actually fall.

## Pilot design · proposed

Before touching merchant data, run the [moderated study](../research/protocol.md) with synthetic orders. Agree on the eligible population, handling-time definition, cost assumptions, acceptable quality differences and the test duration with the merchant. Estimate sample size from baseline dispersion and the smallest worthwhile effect. Do not lock a business target from the example above.

### Preparation

The merchant names accountable leads for Support, Analytics, Engineering and data protection. Require authenticated operators, per-tenant permissions, least-privilege order access, separate read and write scopes, masked logs, encrypted storage and transport, retention and deletion controls, audit trails and a documented incident path. Limit outbound data to approved processors. Do not reuse a shopper's message for training without the appropriate controls.

Verify the helpdesk and warehouse contracts on test orders. Deduplicate writes by tenant, order and action. Monitor stale approvals, missing receipts, queue age, failure rate and latency by policy version. Test rollback to the existing queue before launch. Do not expose the local demo server to customers.

### Four gates

1. **Shadow mode.** Operators keep their tools. Run recommendations silently. A reviewer labels the expected route and owner before seeing the prediction. Audit high-risk cases plus a random sample of apparently routine messages. If sampling, retain inclusion probabilities. Reconcile all critical disagreements before proceeding.
2. **Human-approved assistance.** Allow visibly labelled drafts for one low-risk category. Staff can edit, reject or hold. No action leaves the helpdesk without approval. Review every override at first. Confirm that new messages invalidate outdated actions and that the support lead can pause the feature.
3. **Controlled comparison.** Randomise orders within store, language and initial request type. Keep related threads and follow-ups together. Resolve missing order references through a persistent assignment ledger. Flag ambiguous joins. Use the existing tools, including macros, in the control group. Freeze the model and policy during observation. Include every assigned order, even when nobody uses the suggestion.
4. **Deployment decision.** Wait for both groups to have equal follow-up. Compare staff minutes and all-in cost per assigned order with uncertainty intervals at the pre-agreed decision point. Check repeat contacts, confirmed outcomes and safety by language and issue. Expand only if the effect is worthwhile, quality stays inside the agreed limits and there are no unresolved critical errors. If uncertain, keep the scope fixed.

### Scorecard

| Measure | Calculation |
| --- | --- |
| Primary workload | Active staff minutes across all touches, edits, transfers, investigations and rework / assigned orders. Count parallel operators separately. |
| First response | Median and 90th percentile minutes from first message to first substantive staff reply. Report unanswered orders too. |
| Draft acceptance and edits | Used drafts / drafts shown, and changed drafts / drafts shown. Include rejection reasons. |
| Escalation and ownership | Orders investigated / assigned orders. Wrong specialist destinations / independently labelled specialist orders. |
| Missed mandatory review | Cases given an unsafe routine draft / all cases independently judged to require investigation. Inspect each individually. |
| Seven-day repeat contact | Assigned orders with another related contact within seven days of first contact / assigned orders with complete seven-day observation, across channels. |
| Resolution | Time from opening to a verified category-specific outcome. Report still-open cases, observation window and time to receipt separately. |
| Confirmed return | Accepted physical returns with a matching scan by the agreed deadline / accepted physical returns due by then. |
| Net operating cost | Sum of staff time at loaded rates, tooling, monitoring, rework not included above and allocated setup / assigned orders. Avoid double counting. |

**Stop immediately** for an unsafe disclosure, unexpected money movement, a missed critical payment, identity or safety case, a successful stale approval or a duplicate external action. Disable assistance for the affected scope, restore manual routing, reconcile open orders and notify the accountable owner. Investigate with minimal data. Require a regression test and a successful shadow replay before re-enabling. Support reviews risks daily and Analytics reviews case mix and matured outcomes weekly.

## Changing the review limit

The policy preview answers a different question. With the initial examples, raising the manual review limit from €150 to €299 reduces value-based reviews from three to two among six eligible assessments. One €299 order crosses the limit. That amount describes exposure to a policy change. It does not measure savings. The preview covers the latest assessment per request, including requests staff already handled. It leaves the live policy and all decisions unchanged.
