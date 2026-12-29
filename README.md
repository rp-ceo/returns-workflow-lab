# Second Turn

**AI Decision Systems & Reliability** · A bilingual returns assistant for support teams.

**When should AI step aside?** A shopper wants to return their boots. The store can prepare a reply. Then the shopper mentions a split sole. Second Turn blocks the original draft, sends the case to Claims and shows the operator which detail changed the decision.

[Try the demo](https://rp-ceo.github.io/returns-workflow-lab/#live) · [Open the workspace](https://rp-ceo.github.io/returns-workflow-lab/#inbox) · [Evaluation](docs/verification.md) · [Architecture](docs/architecture.md) · [Pilot design](docs/pilot.md)

![Second Turn with a €79 order, the shopper’s first message and four ways to change the decision](docs/second-turn.jpg)

## One sentence can change the decision

Try the same order with three different follow-ups. Use **See decision trace** to inspect the signals, skipped checks and version history. Use **Try your own case** to start from a different message in English or Spanish. Use fictional details only.

| Shopper's next message | Current action | Reason |
| --- | --- | --- |
| “I haven't worn them.” | Prepare a new draft for approval | The order still meets the policy. |
| “Actually, the sole has split.” | Stop and assign Claims | A reported fault needs investigation. |
| “Me han cobrado dos veces.” | Stop and assign Payments | A charge dispute takes priority over the return. |

The name comes from that second message. The project started as a returns inbox. One early version offered ordinary return instructions for a jacket even though the customer also reported paying twice. That failure changed the design. Each decision now has to account for a second concern and remain valid when a new message arrives.

![A reply in the live playground and the checks behind its routing decision](docs/live-chat.jpg)

## How it works

1. A phrase matcher handles direct requests. A lightweight text classifier compares unfamiliar wording with labelled examples using IDF-weighted character fragments and cosine similarity. A separate pass looks for payment, damage, safety and other concerns.
2. [Store rules](docs/policy.md) check a consistent order reference, sender and order record. For returns, they check delivery, country, age and value. High-risk evidence can stop this path before lookup.
3. A [compact neural writer](training/README.md) proposes English or Spanish wording in the browser. The exported model is 168,475 bytes. A token tagger finds potential products. A GRU writes a draft from a constrained set of facts. An unsafe or incomplete reply can be withheld.
4. A person decides whether to edit, approve, investigate or hold. New evidence can invalidate an earlier draft. A warehouse receipt is a separate event. The prototype never sends a customer email, moves money or creates a shipping label.

JavaScript handles immediate decisions. A Pyodide worker runs the Python workflow and SQLite inbox on demand. Reloading clears the browser session. The local Python application persists decisions and uses a separate fictional order service on loopback. [See the execution paths](docs/architecture.md).

## What the comparison showed

All messages, policies and orders are synthetic. Scores below measure **exact route matches**. The model column replays saved Qwen2.5 1.5B extractions through the application checks. No Qwen call is made when viewing the results.

| Set | Rules | Rules + classifier | Checked Qwen replay |
| --- | ---: | ---: | ---: |
| Original holdout, now known | 24/32 | 30/32 | 30/32 |
| Customer-style regression | 71/80 | 78/80 | 75/80 |

On the original holdout, unnecessary investigations fell from **8/16** routine messages with rules to **2/16** with the classifier. All three methods caught **16/16** mandatory investigations. Qwen misread a shirt that was too small. The classifier struggled with a courier question. Both held a Spanish request about a phone case. The small classifier is the starting point for a shadow pilot.

On a [separate 16-message check](data/probe.json) the classifier matched 12 routes. It held all eight risky cases but sent one payment dispute to general support. The [failure analysis](docs/errors.md) also covers negation, specialist errors and disagreements between labels and store policy. Route quality, reply quality and commercial impact need separate evidence.

[Reproduce the comparison](docs/verification.md) · [Inspect ten SQL queries and sample outputs](analytics/README.md)

## The operator workflow

![Second Turn operator inbox with the latest customer message, investigation owner and decision controls](docs/operations-workspace.jpg)

- Choose **Follow a return**. Add the missing order number, approve the resulting draft and then report damage. The previous approval no longer applies.
- Record an investigation note, mark the review complete and check the simulated warehouse receipt. These are separate steps.
- Submit a fictional ticket under **New ticket**. Try reversing the order of a routine request and a concern. Inspect the destination, search the queue or preview a different value threshold.
- The [HTTP examples](docs/api.md) reproduce a stale approval. The [n8n workflow](automation/n8n/README.md) exercises two dispatch destinations and retries. An optional owner-triggered [GitHub workflow](.github/workflows/demo.yml) can publish a review issue for a fixed synthetic fixture.

## What would make this worth deploying?

In one **illustrative scenario** 600 usable drafts save four minutes each. Thirty extra follow-ups take ten minutes each. That leaves 35 hours of capacity. At €24 per hour, after €140 of assumed operating cost, its value is €700 per month. More rework can make the result negative. No merchant savings have been measured.

Start with [moderated tasks](research/protocol.md) for 3–5 operators. In a [proposed pilot](docs/pilot.md), compare all staff time per assigned order, seven-day repeat contacts, wrong destinations, missed reviews and verified outcomes. Include unused drafts and follow-up work.

## Run locally

The operator desk needs Python 3.9+ with SQLite. On Windows replace `python3` with `py -3`.

```sh
python3 launch_demo.py
```

Open [the local desk](http://127.0.0.1:8765/). Data is saved under `runtime/`. Stop with Ctrl+C. Keep this unauthenticated application on loopback.

For the full case study, including the browser writer, use Node.js 24, npm and Python. The first build downloads locked dependencies and checksum-verified Pyodide files. It needs internet access and curl. Visitors need no key or installation.

```sh
npm ci --ignore-scripts
python3 pages/offline.py
python3 -m http.server 8080 --bind 127.0.0.1 --directory runtime/site
```

Open [the local case study](http://127.0.0.1:8080/#live). For offline use, open `runtime/site/Second-Turn.html` directly in Chrome. The original `ReturnOps.html` download name remains available for existing links. The hosted release and a local checkout may differ.

## Check the work

```sh
python3 -m unittest discover -s tests
npm test
python3 -m analytics.report
python3 -m analytics.probe
python3 -m analytics.export --demo --out runtime/scripted
python3 run_case.py --ticket DEMO-005 --mode demo
```

[Continuous checks](.github/workflows/checks.yml) include browser tests. [Evaluation instructions](docs/verification.md) explain how to replay saved predictions and use a local Ollama model. The n8n CLI test requires a separate local installation.

## Boundaries and optional models

The store has six fictional orders. Email matching is a consistency check. Staff and shoppers are unauthenticated. No live merchant, warehouse or helpdesk is connected. The language coverage is narrow. Some routine messages trigger extra reviews and the compact writer can repeat familiar phrasing.

A browser model already installed on the device may help with wording. [Liquid AI's LFM2.5 1.2B](https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct-GGUF) via [wllama](https://github.com/ngxson/wllama) is an optional download of about 745 MB. The [hosted draft gateway](gateway/README.md) and local OpenAI extractor require separate configuration, can incur charges and are off by default. The normal path needs neither.

## Authorship and licences

I designed the product, defined its decision policies and evaluation criteria, analysed failures and drove the iterations. I used Codex extensively for implementation, testing and debugging.

Roman Petrov · [MIT](LICENSE) · [Geist](assets/geist-LICENSE.txt) · [Geist Mono](assets/geist-mono-LICENSE.txt) · [Optional model terms](pages/ai/LFM-LICENSE.txt) · [Third-party notices](docs/credits.md)
