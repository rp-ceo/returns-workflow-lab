# ReturnOps

**[Try live AI](https://rp-ceo.github.io/returns-workflow-lab/#live)** · [Open the inbox](https://rp-ceo.github.io/returns-workflow-lab/) · [Test results](docs/verification.md) · [Pilot design](docs/pilot.md) · [n8n workflow](automation/n8n/README.md)

A shopper asks to return a pair of shoes. Then they mention the sole has split. Should the store still send the standard return instructions?

ReturnOps helps a support operator decide when a reply is ready to review and when a specialist needs to investigate. It reads English and Spanish requests, checks fictional order records and revisits the decision after each reply. A human approves every draft. No messages, labels or refunds go out.

![A shopper mentions a split sole in a follow-up. The browser model responds and the case moves to Claims.](docs/live-chat.jpg)

## Write as a shopper

Open [Live AI](https://rp-ceo.github.io/returns-workflow-lab/#live), choose a fictional order and type a message in English or Spanish. Select **Load & send**. Try asking to return a pair of boots, then mention a split sole. Watch the decision change from a draft to a claims review.

The first load downloads about 745 MB, including [Liquid AI’s LFM2.5 1.2B Instruct](https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct-GGUF) from Hugging Face. [wllama](https://github.com/ngxson/wllama) runs it on the browser’s CPU. No sign-in, installation, API key or cloud inference is required. A desktop browser with free memory works best. The inbox opens without downloading the model.

The browser saves verified model weights when storage permits. **Model and storage → Remove saved model** clears that file. Messages stay in the tab. Reloading clears the conversation and any inbox edits.

## Try the inbox

![ReturnOps inbox showing a shoe return, its closest matching example and the order checks behind a suggested reply](docs/operations-workspace.jpg)

1. Choose **Follow a return**. Add the missing order number, then report the damage in the same conversation. The original draft becomes unavailable.
2. Enter a note, mark the investigation reviewed and check the warehouse receipt. The simulated scan confirms the store received the shoes. A review alone cannot confirm receipt.
3. Choose **New ticket** and enter your own fictional request. Try “I want to return the lamp. It smells like burning plastic.” Reverse the sentences and check whether both versions land in review.
4. Open **Verification** to compare decisions with rules alone, the inbox classifier and a recorded local language model. **Test a policy** previews a different review threshold. **Pilot** estimates staff time under assumptions you can change.

The public site needs no account. It loads 15 prepared cases and runs Python and SQLite in a browser worker for new requests. Reloading clears your changes. Use fictional data only.

For a copy that works without a connection, open **Workflow → Download offline demo**. Save the [standalone HTML file](https://rp-ceo.github.io/returns-workflow-lab/ReturnOps.html) and open it in Chrome. It includes the inbox, Python runtime and fictional data. Live generation is available on the web version.

## How it decides

- **Read the conversation.** Phrase rules identify direct requests. A nearest-neighbour classifier compares less familiar wording with labelled examples. A separate pass looks for evidence of faults, disputed charges and other problems, even when the shopper also asks for an ordinary return.
- **Check the order.** Code checks the supplied reference, email match, delivery status, country, age and order value where applicable. The fictional store allows 30 days for returns. An order above €150 requires review. The policy clock is fixed for repeatable results.
- **Prepare the next step.** A template asks for missing information or drafts a return or tracking reply. Conflicting records, unsupported actions and unresolved risks go to an operator with the evidence and next step.
- **Keep the decision current.** Each change checks the processing attempt and review revision. A held draft needs an explicit release. A material customer reply invalidates the old approval. A second submission of the same event reuses its receipt.

In **Live AI**, the [same Python workflow](workflow.py) checks each customer turn. The [browser model](pages/ai/model.mjs) drafts a reply using the conversation and the [decision context](pages/ai/reply.mjs). Generated text can miss details or invent facts. Wording checks can trigger one rewrite or withhold a draft. They cannot guarantee accuracy. A draft can move to the inbox for human editing only if the policy checks allow it. When a case needs investigation, only the customer messages move across.

**Verification** separately compares saved Qwen2.5 predictions against the inbox classifier. Those scores measure routing decisions. They do not measure the accuracy of live LFM replies.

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

Open [Live AI on localhost](http://127.0.0.1:8080/#live). The build checks pinned Pyodide files and copies the locked wllama runtime. The model is fetched only after a visitor opts in. The standalone inbox is `runtime/site/ReturnOps.html`.

## Boundaries

The optional local OpenAI adapter needs explicit opt-in and a separate key. It can incur charges and sends message text to the provider. It is off by default. The public site, automated tests and n8n example need no API key. A separate owner-triggered GitHub workflow can publish a review issue for an unchanged fictional fixture.

The email check only compares strings. There is no authenticated shopper or operator, live shop, warehouse connection or helpdesk. The [pilot plan](docs/pilot.md) covers the controls and measurements needed before introducing real data.

[ReturnOps license](LICENSE) · [Model license](pages/ai/LFM-LICENSE.txt) · [wllama license](https://rp-ceo.github.io/returns-workflow-lab/ai/LICENSE.txt)
