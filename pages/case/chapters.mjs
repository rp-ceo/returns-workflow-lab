import {
  $,
  icon,
  label,
  title,
  action,
  source,
  repo,
  step,
  escape as html,
  readFile,
} from "./ui.mjs";

const stack = [
  [
    "Customer message",
    "Capture the conversation",
    "The shopper chooses a fictional order or starts without a reference. A follow-up adds to the thread. An acknowledgement can leave the current decision intact. A material change creates a new version in the inbox.",
    "ticket_id · sender · message · order_id?",
    "pages/ai/chat.mjs",
    "operations.py",
  ],
  [
    "Intent",
    "Identify the request",
    "The reader normalizes accents, case and apostrophes. Clear phrases take priority. For uncertain wording it compares sets of three- and four-character fragments using IDF-weighted cosine similarity. The closest supported class must score at least 0.40 and lead the next class by 0.09. These are similarity cutoffs, not probabilities.",
    "return_request · delivery_status · other",
    "intent.py",
    "pages/ai/intent.mjs",
  ],
  [
    "Concerns",
    "Check for reasons to stop",
    "The system looks for additional risks across clauses, even when a return is clear. Negation can suppress a damage signal. A separate example matcher requires 0.48 similarity and a 0.10 lead. Context checks and an ordered list of concerns determine who investigates.",
    "flags[] · evidence · team",
    "signals.py",
    "routing.py",
  ],
  [
    "Order & policy",
    "Verify store facts",
    "On a routine path, check for conflicting references, find the order and match its sender. Missing information can trigger a request for an order number. A return also needs a delivery, a supported country and a value and age within store limits. A service failure stops drafting.",
    "order · checks[] · route · policy_version",
    "workflow.py",
    "pages/ai/check.mjs",
  ],
  [
    "Reply writer",
    "Generate constrained wording",
    "A seven-token context model finds item names. The planner selects case features. A single-layer GRU predicts one token at a time from 40 word dimensions and 64 context dimensions, with 96 hidden units. The browser fills verified details and withholds incomplete or unsafe text. The inbox can use a standard template.",
    "290 synthetic draft examples · 642 tokens · 59 features",
    "training/train.py",
    "pages/ai/decoder.mjs",
    "pages/ai/compose.mjs",
    "pages/ai/reply.mjs",
  ],
  [
    "Operator",
    "Keep the final decision with staff",
    "A human can edit, approve or hold a draft, or investigate an exception. Each saved action includes the attempt and revision it applies to. A conflict requires a fresh read. Receipt verification is a separate operation available on one simulated warehouse record.",
    "attempt · revision · event_id · review",
    "operations.py",
    "decisions.py",
  ],
  [
    "Investigation",
    "Withhold the routine draft",
    "A safety, payment or damage signal can stop processing before the order lookup. A later policy failure can also require a review. The case keeps its reason and owner. A preview in the free chat is an acknowledgement only. It cannot be approved on a held case.",
    "human_review · issue_name · owner",
    "inbox.py",
    "signals.py",
  ],
  [
    "Event history",
    "Keep the evidence",
    "The local Python service writes the latest result, prior attempts and operator events to SQLite. In the static demo a worker runs Python through Pyodide in browser memory. Reloading resets that session. The analytics export uses pseudonymous IDs and excludes raw messages and notes.",
    "runs · run_attempts · ops_events",
    "pages/worker.js",
    "analytics/export.py",
  ],
];

const environments = [
  [
    "Browser demo",
    "Runs here",
    "JavaScript reads messages and checks orders. A compact neural model writes previews. The operator inbox starts a Python worker on demand. A browser model can be used if already available.",
    "pages/ai/chat.mjs",
  ],
  [
    "Local application",
    "Separate process",
    "Python serves the operator interface and HTTP endpoints. SQLite persists decisions across restarts. A separate mock order service and n8n exercise lookup, dispatch and replay.",
    "app.py",
  ],
  [
    "Larger local writer",
    "Optional",
    "LFM2.5 1.2B runs through wllama after an explicit download of about 745 MB on supported browsers. The compact path does not need it.",
    "pages/ai/model.mjs",
  ],
  [
    "Hosted writer",
    "Disabled here",
    "An optional server gateway can request wording from GPT-5.4 mini with a local fallback. It cannot grant approval. It requires separate infrastructure and funding controls. The local Python API also has an optional classification path.",
    "gateway/draft.mjs",
  ],
  [
    "Recorded predictions",
    "Evaluation only",
    "The evaluation replays Qwen2.5 1.5B outputs through the application checks. It compares routing. A recorded prediction never writes the shopper’s live reply.",
    "evaluate.py",
  ],
  [
    "Merchant deployment",
    "Proposed",
    "A real deployment would need tenant boundaries, authentication, live order contracts, monitoring, retention controls, a rollback path and accountable reviewers.",
    "docs/pilot.md",
  ],
];

function architecture(body) {
  body.innerHTML =
    title(
      "System architecture",
      "Four jobs, one decision.",
      "The classifier reads the request. Store rules decide what is allowed. The writer proposes wording. A person approves or investigates.",
    ) +
    `
 <div class="arch-grid">
 <div class="blueprint">
 <div class="blue-label"><span>Execution path</span><span>Choose a component</span></div>
 <div class="diagram">
   <div class="wire wire-start"></div><div class="wire wire-risk"></div><div class="wire wire-safe"></div>
   <div class="wire wire-fail"></div><div class="wire wire-yes"></div><div class="wire wire-invest"></div>
   <div class="wire wire-write"></div><div class="wire wire-history"></div>
   ${stack.map(([name], i) => `<button class="diagram-node n${i}" data-node="${i}" aria-pressed="false"><span>${step(i + 1)}</span>${name}</button>`).join("")}
   <span class="path-hint risk-hint">Risk</span><span class="path-hint safe-hint">Routine</span>
   <span class="path-hint policy-hint">Fails</span>
 </div>
 </div>
 <section class="arch-explanation" id="arch-explain" aria-live="polite"></section>
 </div>
 <div class="st-end small-end"><div><h3>Inside the model file</h3><p>PyTorch trains the item tagger and the draft network. Both export into one signed 8-bit bundle with per-tensor scales. Many feature combinations have one reference phrase. Unfamiliar language can still fail.</p></div>
 <div class="model-figures"><div><strong>157,111</strong><span>Combined parameters</span></div><div><strong>168,475</strong><span>Bytes with metadata</span></div></div></div>
 <div class="subhead"><h2>What runs where?</h2>${action("reliability", "Explore failure handling")}</div>
 ${environments.map(([name, state, detail, file]) => `<details class="open-section"><summary><b>${name}</b><span>${state}</span>${icon("down")}</summary><p>${detail}</p>${source(file, file)}</details>`).join("")}
 <div class="st-end"><div><h3>Try a different policy.</h3><p>Keep the messages fixed and see how a change in eligibility affects the work queue.</p></div>${action("policy", "Open policy lab", "st-button dark")}</div>`;
  function display(i) {
    body
      .querySelectorAll("[data-node]")
      .forEach((b) =>
        b.setAttribute("aria-pressed", i === Number(b.dataset.node)),
      );
    const [name, heading, copy, output, ...files] = stack[i];
    $("arch-explain").innerHTML =
      `<div class="kicker">${step(i + 1)} · ${name}</div><h2>${heading}</h2><p>${copy}</p><div class="model-output">${output}</div><div class="source-list">${files.map((f) => source(f, f)).join("")}</div>`;
  }
  body
    .querySelectorAll("[data-node]")
    .forEach((b) => (b.onclick = () => display(Number(b.dataset.node))));
  display(2);
}
const safeguards = [
  [
    "Duplicate event",
    "Replay once",
    "Send the same event ID and body twice. The stored result comes back with replayed=true. A different body under that ID conflicts. No extra decision is written.",
    "tests/test_operations.py",
  ],
  [
    "Stale approval",
    "Reject the old version",
    "An operator opens a draft. A new customer message moves the case to Claims. The old attempt can no longer be approved. Reload and inspect the new message.",
    "tests/test_recovery.py",
  ],
  [
    "Order service unavailable",
    "Hold for verification",
    "The configured service times out. The workflow records the failed stage and routes to a person. It never silently substitutes a successful fixture. A retry creates a new attempt.",
    "tests/test_integrations.py",
  ],
  [
    "Conflicting orders",
    "Withhold details",
    "A shopper selects one order and mentions another. Resolve the conflict before disclosing tracking or return details.",
    "tests/test_routing.py",
  ],
  [
    "Changed request",
    "Re-evaluate the conversation",
    "The operator can follow a shoe return from a missing order number to a draft and then a damage report. Previous decisions remain in history.",
    "tests/test_inbox.py",
  ],
  [
    "Wrong specialist",
    "Test the owner separately",
    "PAIR-06-1 initially went to general support. A review was correct, but Claims should have received it. The bilingual stress suite now checks both outcomes.",
    "tests/test_second_turn.py",
  ],
  [
    "Concurrent operators",
    "Reject conflicting writes",
    "Two operators act on one revision. A transaction rechecks the attempt and revision before the write. A stale decision must be refreshed.",
    "tests/test_second_turn.py",
  ],
  [
    "Invalid model output",
    "Block unsupported actions",
    "Incomplete classification data cannot bypass required fields or store rules. In the browser an unsafe reply is withheld. The next step is human inspection.",
    "tests/test_workflow.py",
  ],
];
function reliability(body) {
  body.innerHTML =
    title(
      "Reliability · Failure handling",
      "What happens when things go wrong?",
      "Inspect the behavior each test protects. A success response records an internal decision only.",
    ) +
    `
 <div class="reliability-list">${safeguards.map(([name, summary, detail, file], i) => `<details class="open-section" ${i === 1 ? "open" : ""}><summary><small>${step(i + 1)}</small><b>${name}</b><span>${summary}</span>${icon("down")}</summary><p>${detail}</p>${source(file, "Read the test")}</details>`).join("")}</div>
 <div class="st-end"><div><h2>One ticket, two queues</h2><p>The n8n workflow posts a synthetic ticket to the local API, branches on the saved decision and acknowledges the destination. A duplicate dispatch does not create a second action. No message leaves the test environment.</p></div><div>${source("automation/n8n/returns-triage.json", "Inspect n8n flow")} ${source("docs/api.md", "API examples")}</div></div>
 <div class="st-end"><div><h2>Try the recovery path</h2><p>Choose Follow a return in the inbox. Add the suggested replies. Compare the prior approval with the new investigation before verifying a simulated receipt.</p></div>${action("inbox", "Open Workspace", "st-button dark")}</div>`;
}

function pilot(body) {
  const stages = [
    [
      "Shadow mode",
      "Record the staff decision independently, then compare against the silent recommendation. Audit every proposed exception and a sample of drafts.",
    ],
    [
      "Human-approved assistance",
      "Enable drafts for a narrow return category. Keep the operator in control. Log edits, blocked approvals and misrouted investigations.",
    ],
    [
      "Controlled comparison",
      "Randomise by order within store and language. Keep all follow-ups together. Include every assigned case, even when the draft goes unused.",
    ],
    [
      "Deployment decision",
      "Expand only with lower total effort, stable seven-day repeat contacts and verified outcomes. Pause for any unsafe disclosure, missed critical review or unauthorised action.",
    ],
  ];
  body.innerHTML =
    title(
      "Pilot design · Proposed",
      "Would this help a real team?",
      "Start with 3–5 support specialists using fictional cases. Then test a narrow workflow with one merchant. No study has been run.",
    ) +
    `
 <div class="pilot-layout"><section class="st-ink"><div class="kicker">First test · Moderated study</div><h2>Can an operator spot a change?</h2><p>Pair comparable cases. Alternate manual and assisted task order and use different messages per participant. Time the whole task, capture edits, then have an independent reviewer grade decisions.</p>${source("research/protocol.md", "Open the protocol")}${source("research/observations.csv", "Observation sheet")}</section>
 <div>${stages.map(([heading, copy], i) => `<section class="pilot-step"><span class="kicker">${step(i + 1)}</span><div><h3>${heading}</h3><p>${copy}</p></div></section>`).join("")}</div></div>
 <div class="st-end"><div><h3>Count every minute on the order.</h3><p>Include investigations, editing and repeat contacts. Track first response, approvals, reopens, specialist errors, confirmed outcomes and cost per order. Protect access and minimise retained data before any live test.</p></div>
 <div>${source("docs/pilot.md", "Pilot and stop rules")} ${source("analytics/README.md", "Metric definitions")}</div></div>`;
}

function project(body) {
  body.innerHTML =
    title(
      "Engineering & ownership",
      "Building Second Turn.",
      "A portfolio project by Roman Petrov. It explores how an e-commerce support team can use a changing conversation without losing control of the decision.",
    ) +
    `
 <div class="pilot-layout"><section class="st-ink"><div class="kicker">My contribution</div><h2>Product, policy and evaluation.</h2>
 <p>I defined the workflow, chose the review boundaries and evaluation criteria, analysed failures and directed the iterations. I used Codex extensively for implementation, testing and debugging.</p>
 <a class="st-button lime" href="${repo}" target="_blank" rel="noopener">GitHub repository ${icon("external")}</a>
 ${window.offlineDesk ? "" : '<a href="./Second-Turn.html" class="st-link" download>Download offline demo</a>'}</section>
 <div class="doc-rows">
 ${[
   ["Product and architecture", "docs/architecture.md"],
   ["Review rules", "docs/policy.md"],
   ["Training and export", "training/README.md"],
   ["Methods and limitations", "docs/verification.md"],
   ["Error analysis", "docs/errors.md"],
   ["Event definitions and SQL", "analytics/README.md"],
   ["Integration examples", "docs/api.md"],
   ["Usability protocol", "research/protocol.md"],
   ["Deployment criteria", "docs/pilot.md"],
   ["Licence", "LICENSE"],
 ]
   .map(([name, f]) => source(f, name))
   .join("")}
 </div></div><div class="st-end"><div><h3>What remains unproven</h3><p>Fictional orders, synthetic messages and a simulated warehouse cannot establish live accuracy, customer satisfaction or cost reduction. The next step is a supervised workflow comparison.</p></div>${action("pilot", "See the study design")}</div>`;
}

export function chapter(body, key) {
  ({ architecture, project, reliability, pilot })[key](body);
}

let files;
export function sources() {
  const viewer = document.createElement("dialog");
  viewer.id = "st-reader";
  viewer.innerHTML = `<div class="reader-head"><strong id="reader-title"></strong><button aria-label="Close source">${icon("clear")}</button></div><pre tabindex="0"></pre>`;
  viewer.setAttribute("aria-labelledby", "reader-title");
  document.body.append(viewer);
  const code = viewer.querySelector("pre");
  viewer.querySelector("button").onclick = () => viewer.close();
  viewer.onclick = (e) => {
    if (e.target === viewer) viewer.close();
  };
  document.addEventListener("click", async (e) => {
    const link = e.target.closest("[data-file]");
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const path = link.dataset.file;
    $("reader-title").textContent = path;
    code.textContent = "Opening source…";
    viewer.showModal();
    try {
      files ||= await readFile("./library.json");
      if (!Object.hasOwn(files, path))
        throw new Error("This file isn't included in the local edition.");
      code.textContent = files[path];
      code.scrollTop = 0;
    } catch (err) {
      code.textContent = err.message;
    }
  });
}
