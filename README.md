# ReturnOps

**[Try live AI](https://rp-ceo.github.io/returns-workflow-lab/#live)** · [Open the inbox](https://rp-ceo.github.io/returns-workflow-lab/#inbox) · [Test results](docs/verification.md) · [Pilot design](docs/pilot.md) · [n8n workflow](automation/n8n/README.md)

A shopper asks to return a pair of shoes. Then they mention the sole has split. Should the store still send the standard return instructions?

ReturnOps helps a support operator decide when a reply is ready to review and when a specialist needs to investigate. It reads English and Spanish requests, checks fictional order records and revisits the decision after each reply. A human approves every draft. No messages, labels or refunds go out.

![A shopper mentions a split sole in a follow-up. The browser model responds and the case moves to Claims.](docs/live-chat.jpg)

## Write as a shopper

[Open the chat](https://rp-ceo.github.io/returns-workflow-lab/#live) and write in English or Spanish. Try “Can I return my green boots?” Then add “Actually the sole has split.” The second message changes the case from a routine draft to a claims review.

The chat works without an account, installation, API key or inference server. A [small returns model](training/README.md) runs in your browser. Its weights are under 170 KB. It handles a limited set of store questions and can repeat itself or misunderstand unfamiliar wording. Messages stay in the tab. Use fictional details only.

The reply label shows which model wrote each draft. If the browser already has a language model ready, it can help with wording. Under **How the model works**, you can also choose to download [Liquid AI’s LFM2.5 1.2B](https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct-GGUF) and run it with [wllama](https://github.com/ngxson/wllama). This optional download is about 745 MB and requires a separate click. **Remove saved model** clears the cached weights.

## Try the inbox

![ReturnOps inbox showing a shoe return, its closest matching example and the order checks behind a suggested reply](docs/operations-workspace.jpg)

1. Choose **Follow a return**. Add the missing order number, then report the damage in the same conversation. The original draft becomes unavailable.
2. Enter a note, mark the investigation reviewed and check the warehouse receipt. The simulated scan confirms the store received the shoes. A review alone cannot confirm receipt.
3. Choose **New ticket** and enter your own fictional request. Try “I want to return the lamp. It smells like burning plastic.” Reverse the sentences and check whether both versions land in review.
4. Open **Verification** to compare decisions with rules alone, the inbox classifier and a recorded local language model. **Test a policy** previews a different review threshold. **Pilot** estimates staff time under assumptions you can change.

The [inbox](https://rp-ceo.github.io/returns-workflow-lab/#inbox) starts with 15 examples. Opening it loads Python and SQLite in a browser worker. Reloading clears the chat and any inbox edits.

For a copy that works without a connection, open **Workflow → Download offline demo**. Save the [standalone HTML file](https://rp-ceo.github.io/returns-workflow-lab/ReturnOps.html) and open it in Chrome. It includes the compact model, inbox, Python runtime and fictional data.

## How it decides

- **Read the conversation.** Phrase rules identify direct requests. A nearest-neighbour classifier compares less familiar wording with labelled examples. A separate pass looks for evidence of faults, disputed charges and other problems, even when the shopper also asks for an ordinary return.
- **Check the order.** Code checks the supplied reference, email match, delivery status, country, age and order value where applicable. The fictional store allows 30 days for returns. An order above €150 requires review. The policy clock is fixed for repeatable results.
- **Prepare the next step.** A template asks for missing information or drafts a return or tracking reply. Conflicting records, unsupported actions and unresolved risks go to an operator with the evidence and next step.
- **Keep the decision current.** Each change checks the processing attempt and review revision. A held draft needs an explicit release. A material customer reply invalidates the old approval. A second submission of the same event reuses its receipt.

The live chat uses a [JavaScript policy check](pages/ai/check.mjs) with [rules and data exported from Python](pages/catalog.py). This lets the shopper type before the inbox loads. When you move a conversation to the inbox, the [Python workflow](workflow.py) checks it again. Only a matching, draftable decision can carry the generated text into the editor. A held case moves without a draft.

**Verification** separately compares saved Qwen2.5 predictions against the inbox classifier. Those scores measure routing decisions. Draft quality needs separate review.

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

To test the interface and build the web version with Live AI, use Node.js 24 and Python.

```sh
npm ci --ignore-scripts
npm test
python3 pages/offline.py
python3 -m http.server 8080 --bind 127.0.0.1 --directory runtime/site
```

Open [Live AI on localhost](http://127.0.0.1:8080/#live). The build checks pinned Pyodide files and copies the locked wllama runtime. The compact model ships with the site. Only the larger model requires a separate download. The standalone demo is `runtime/site/ReturnOps.html`.

## Boundaries

The [optional draft service](gateway/README.md) runs separately from GitHub Pages. It supports GPT-5.4 mini for opt-in chats and switches back to the device model if a request fails or a draft fails its checks. The public demo has no service configured.

The optional local OpenAI adapter needs explicit opt-in and a separate key. It can incur charges and sends message text to the provider. It is off by default. The public site, automated tests and n8n example need no API key. A separate owner-triggered GitHub workflow can publish a review issue for an unchanged fictional fixture.

The email check only compares strings. There is no authenticated shopper or operator, live shop, warehouse connection or helpdesk. The [pilot plan](docs/pilot.md) covers the controls and measurements needed before introducing real data.

[ReturnOps license](LICENSE) · [Model license](pages/ai/LFM-LICENSE.txt) · [wllama license](https://rp-ceo.github.io/returns-workflow-lab/ai/LICENSE.txt)
