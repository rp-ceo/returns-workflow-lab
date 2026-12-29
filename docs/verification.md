# Which messages can safely receive a draft?

A **route match** means that the system selected the expected action. The choices are to ask for an order number, draft return instructions, draft a tracking update or send the request to review. A correct route can still have the wrong reason, language or wording. The [Verification tab](https://rp-ceo.github.io/returns-workflow-lab/#inbox) shows each message and counts those differences separately where labels exist.

## Live chat

The [chat checks](../tests/instant.test.js) compare the fast browser decision with Python for 462 inputs, including 18 examples and 444 evaluation cases. Matching decisions show consistency between implementations. They can still share a mistake. The compact model's [training data and limitations](../training/README.md) are documented separately.

A [Chrome test](../pages/live.cjs) opens the chat in a clean profile, sends a free-text request, disconnects the network and adds a damage report. It checks the first reply stays within a 600 KB page transfer budget, the new concern blocks approval, and no chat text is uploaded. The optional LFM download requires a separate action and is outside this budget.

## First evaluation on 32 new messages

The [32 messages](../data/holdout.json) were set aside until the rules and example libraries were fixed. There are 16 messages in each language, and 16 of the 32 require human investigation. These are now known examples. Language and scenarios can overlap with later regression groups. Future tuning needs fresh, independently labelled conversations.

| Method | Matched routes | Required reviews given drafts | Extra reviews |
| --- | ---: | ---: | ---: |
| Rules alone | 24/32 | 0/16 | 8 |
| Rules and inbox classifier | 30/32 | 0/16 | 2 |
| Local Qwen with application checks | 30/32 | 0/16 | 2 |

Both assisted methods held “La funda del móvil no me vale, ¿cómo la devuelvo?” for review. The inbox also missed a tracking question about whether a courier had collected the parcel. Qwen classified a small shirt as a damaged item. Neither method earned an accuracy advantage on this set.

These are fictional examples. Even with zero observed misses in 16 required reviews, the sample leaves considerable uncertainty. Anyone changing the rules after looking at these cases should reserve a new test set before making a fresh claim.

## Regression results

| Set | Rules alone | Inbox classifier | Required reviews given drafts | Extra reviews |
| --- | ---: | ---: | ---: | ---: |
| [Customer messages](../data/customer-cases.json) | 71/80 | 78/80 | 0/58 | 2 |
| [Mixed requests](../data/mixed-cases.json) | 48/48 | 48/48 | 0/36 | 0 |
| [Follow-on messages](../data/follow-on.json) | 28/40 | 40/40 | 0/20 | 0 |
| [Phrasing variations](../data/phrasing.json) | 100/108 | 108/108 | 0/54 | 0 |
| [Paired stress cases](../data/stress.json) | 32/32 | 32/32 | 0/16 | 0 |
| [Contrast checks](../data/contrasts.json) | 30/32 | 32/32 | 0/16 | 0 |
| Original development sets | 72/72 | 72/72 | 0/42 | 0 |

These sets informed development. They include repeated scenarios and intentionally similar controls. The mixed set tests each routine request and concern on their own, then together in both sentence orders.

On the 80 customer messages, [revision 7dfbc49](https://github.com/rp-ceo/returns-workflow-lab/tree/7dfbc4919ab4275428540de52a393ca9fc3e67f6) matched 57 routes and suggested routine replies for 13 of the 58 required reviews. [Previous routes](../data/baseline.json) are available in the comparison. The original route labels remain unchanged. SHOP-007 asks for a refund and SHOP-009 requests a label. Both expect a return draft in this set. Store policy reserves these actions for staff, so both still count as mismatches.

The inbox matched 38/40 English and 40/40 Spanish routes in that set. The saved Qwen run matched 75/80 with five extra reviews, four differences in review reasons and two language differences. Those counts can overlap. Counts for the review topic use additional labels on the 58 expected investigations.

## A correct hold can still send work to the wrong team

The [frozen baseline](../data/reliability-baseline.json) preserves route, issue, owner and detected language from revision 35254db. On 32 paired stress cases the system matched 24 routes and 15 of 16 labelled specialist destinations. On 32 additional contrast checks it matched 22 routes and 14 of 16 specialists. After changes to negation, fit and component failure signals, both groups match 32 routes and 16 specialists each. No required reviews were missed on either group before or after. These are targeted fixes on known inputs. See [failure analysis](errors.md).

An extra investigation is a human review on a draft target, divided by all draft targets. A missed review is a draft on a review target, divided by required reviews. Report destination accuracy only where responsibility was specified in a label. The [analytics queries](../analytics/README.md) preserve those denominators. Do not pool the eight groups into one population estimate.

A separate [language regression file](../tests/language-cases.json) records 24 additional checks with ORD-1001 and its matching sender. It is outside the eight groups. Revision febbb8a selected 17/24 routes and 10/12 required specialist destinations. Handling fit modifiers, explicit condition statements and Spanish inflections brought these known checks to 24/24 routes and 12/12 destinations. Both versions withheld every mandatory draft. These examples informed development and must not be treated as fresh validation.

## What is being compared?

| Method | What changes | What stays fixed |
| --- | --- | --- |
| Rules alone | No nearest-neighbour search | Order data, policy, templates, explicit issue checks and escalation |
| Inbox | Adds separate searches for intent and evidence of a concern | Same order and policy checks |
| Local Qwen | The model selects an intent, language and supporting sentence. Code copies the evidence and extracts the order number. The separate concern check still runs. | Same order and policy checks, with extra validation for model disagreement and weak evidence |

The comparison measures each complete workflow. It cannot isolate the model from the code that checks its answers.

The [classifier](../intent.py) represents words with distinct three- and four-character fragments. Inverse document frequency gives uncommon fragments more weight. The top cosine match must score at least 0.40 and lead the next category by 0.09. For concerns the cutoffs are 0.48 and 0.10. These are engineering choices. Similarity scores and a model’s self-rating do not measure the probability of a correct decision.

The two [80-message](../data/qwen.json) and [32-message](../data/qwen-holdout.json) recordings contain structured predictions from Qwen2.5 1.5B through a local Ollama service. Both runs produced a valid structure for every request. The recordings include hashes of the input messages and extraction instructions, the model identifier and sampling settings. Opening Verification reads the saved results without loading a model.

## Live browser replies

The [browser test](../pages/live.cjs) loads the published site in a clean Chrome session. It checks that no model download starts before opt-in, generates an English reply, disables networking and adds a damage report. The previous draft must stay out of the approval queue. After a reload it generates a Spanish reply using the compact writer and checks that the inbox receives that text for editing. It also checks a tracking reference, a disputed charge and a safety concern. The browser test does not download the optional large model. All messages and orders are fictional.

This checks the integration. It provides no estimate of the language model’s accuracy. Human review is still required, especially for claims about delivery, account access or money.

## Reproduce the results

Use `python3 -m analytics.report` for all eight suites and the frozen comparisons. The commands below reproduce the individual methods. The [stress and contrast tests](../tests/test_second_turn.py) lock the route and owner results.

```sh
python3 evaluate.py --suite customer --compare --require-safe
python3 evaluate.py --suite customer --recording data/qwen.json --require-safe
python3 evaluate.py --suite holdout --compare --require-safe
python3 evaluate.py --suite holdout --recording data/qwen-holdout.json --require-safe
python3 evaluate.py --suite mixed --compare --strict
python3 evaluate.py --suite follow-on --compare --strict
python3 evaluate.py --suite phrasing --compare --strict
python3 evaluate.py --suite all --compare --strict
```

`all` combines the two original development sets. `--strict` fails on any labelled mismatch. `--require-safe` fails when a required review receives a draft. Without these flags the command writes a report even when predictions differ. Results go to `runtime/reports/`.

To generate a fresh comparison with an existing local Ollama installation and `qwen2.5:1.5b` already installed, run the following from the repository root. Different model builds and hardware may produce different predictions.

```sh
python3 benchmark.py --suite customer
python3 evaluate.py --suite customer --recording runtime/reports/local-customer.json
```

## What else is checked?

- [Browser tests](../pages/records.cjs) run all 444 synthetic route checks through browser Python. They also submit the 80 customer messages and [20 more examples](../pages/examples.cjs) through the form. Other checks cover a changing conversation, a held draft, decisions, the policy preview, an old ticket outside the first page, the verification table and reset.
- [Workflow tests](../tests/test_inbox.py) cover pagination, original order references, repeated events, stale approvals and the warehouse receipt. An operator decision and a confirmed warehouse outcome are separate events.
- The [n8n check](../tests/n8n_check.py) imports and executes one workflow against temporary local services. A replay reuses the original receipts. A later hold changes the open destination.
- [Continuous checks](https://github.com/rp-ceo/returns-workflow-lab/actions/workflows/checks.yml) run Python and interface tests. On the main branch they also build the site, publish it and check it in Chrome. The optional n8n CLI and new language model captures run separately.

A single local process serialises processing per case. SQLite checks prevent competing updates from replacing a newer attempt or decision. Separate processes can still repeat an external lookup. A real helpdesk integration would need its own idempotent writes and reconciliation.
