# ReturnOps

**[Open the demo](https://rp-ceo.github.io/returns-workflow-lab/)** · [Test results](docs/verification.md) · [Pilot design](docs/pilot.md) · [n8n workflow](automation/n8n/README.md)

A shopper asks to return a pair of shoes. Then they mention the sole has split. Should the store still send the standard return instructions?

ReturnOps helps a support operator decide when a reply is ready to review and when a specialist needs to investigate. It reads English and Spanish requests, checks fictional order records and revisits the decision after each reply. A human approves every draft. No messages, labels or refunds go out.

![ReturnOps inbox showing a shoe return, its closest matching example and the order checks behind a suggested reply](docs/operations-workspace.jpg)

## Try it

1. Choose **Follow a return**. Add the missing order number, then report the damage in the same conversation. The original draft becomes unavailable.
2. Enter a note, mark the investigation reviewed and check the warehouse receipt. The simulated scan confirms the store received the shoes. A review alone cannot confirm receipt.
3. Choose **Try a message** and enter your own fictional request. Try “I want to return the lamp. It smells like burning plastic.” Reverse the sentences and check whether both versions land in review.
4. Open **Verification** to compare decisions with rules alone, the inbox classifier and a recorded local language model. **Test a policy** previews a different review threshold. **Pilot** estimates staff time under assumptions you can change.

The public site needs no account. It loads 15 prepared cases and runs Python and SQLite in a browser worker for new requests. Reloading clears your changes. Use fictional data only.

For a copy that works without a connection, open **Workflow → Download offline demo**. Save the [standalone HTML file](https://rp-ceo.github.io/returns-workflow-lab/ReturnOps.html) and open it in Chrome. The runtime and fictional data are included.

## How it decides

- **Read the conversation.** Phrase rules identify direct requests. A nearest-neighbour classifier compares less familiar wording with labelled examples. A separate pass looks for evidence of faults, disputed charges and other problems, even when the shopper also asks for an ordinary return.
- **Check the order.** Code checks the supplied reference, email match, delivery status, country, age and order value where applicable. The fictional store allows 30 days for returns. An order above €150 requires review. The policy clock is fixed for repeatable results.
- **Prepare the next step.** A template asks for missing information or drafts a return or tracking reply. Conflicting records, unsupported actions and unresolved risks go to an operator with the evidence and next step.
- **Keep the decision current.** Each change checks the processing attempt and review revision. A held draft needs an explicit release. A material customer reply invalidates the old approval. A second submission of the same event reuses its receipt.

The inbox uses a text classifier and templates. The Qwen comparison replays predictions generated locally on fixed messages. It does not generate live replies in the public site.

## What the tests show

| Synthetic set | Rules only | Inbox classifier | Local Qwen with checks |
| --- | ---: | ---: | ---: |
| 80 regression cases | 71/80 | 78/80 | 75/80 |
| 32 cases set aside until the first evaluation | 24/32 | 30/32 | 30/32 |

These are exact matches to the expected **route**. On the 32 held-out messages, the inbox classifier sent two routine requests to review and kept all 16 required investigations out of the draft queue. Qwen also sent two extra cases to review. The two approaches disagreed on which English request to hold. The sample is too small to estimate a real merchant’s error rate.

## Run locally

Python 3.9 or later with SQLite is enough for the local desk. Use `py -3` in place of `python3` on Windows.

```sh
python3 launch_demo.py
```

Open [the local inbox](http://127.0.0.1:8765/) and load the sample queue. The local version stores changes under `runtime/` and looks up fictional orders through a separate loopback HTTP service. Stop it with Ctrl+C.

```sh
python3 -m unittest discover -s tests
python3 evaluate.py --suite customer --compare --require-safe
python3 evaluate.py --suite holdout --recording data/qwen-holdout.json --require-safe
python3 run_case.py --ticket DEMO-005 --mode demo
```

For interface tests, use Node.js 24 and run `npm ci --ignore-scripts` followed by `npm test`. To build the static site and offline file, run `python3 pages/offline.py`. The first build downloads pinned Pyodide files and checks their hashes. Serve the result with `python3 -m http.server 8080 --bind 127.0.0.1 --directory runtime/site`. The standalone file is `runtime/site/ReturnOps.html`.

## Boundaries

The optional local OpenAI adapter needs explicit opt-in and a separate key. It can incur charges and sends message text to the provider. It is off by default. The public site, automated tests and n8n example need no API key. A separate owner-triggered GitHub workflow can publish a review issue for an unchanged fictional fixture.

The email check only compares strings. There is no authenticated shopper or operator, live shop, warehouse connection or helpdesk. The [pilot plan](docs/pilot.md) covers the controls and measurements needed before introducing real data.

[MIT license](LICENSE)
