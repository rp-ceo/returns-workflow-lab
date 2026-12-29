import {
  $,
  escape as html,
  icon,
  label,
  hold,
  title,
  readFile,
  action,
  tabGroup,
  source,
} from "./ui.mjs";
const names = {
  rules: "Rules only",
  classifier: "Rules + classifier",
  qwen: "Recorded Qwen",
};
const descriptions = {
  holdout:
    "Set aside for the original comparison. Its errors are now known. A new blind sample is needed for future model selection.",
  customer:
    "Customer-style regression cases. The first version is a historical snapshot. Current rules use later safeguards.",
  stress:
    "Eight English and Spanish message families, four variants each. These examples were used to repair the system.",
  contrasts:
    "Additional paired checks for fit, damage, payments and negation. Known regressions, written before the repair.",
  "follow-on":
    "Full conversation text in one input. This checks routing. Separate workflow tests cover stale approvals.",
  mixed:
    "Multiple concerns in the same message, including exceptions that take priority over routine requests.",
  phrasing:
    "Known English and Spanish variations of the same underlying intents.",
  all: "Original development cases. Useful for regressions, unsuitable for estimating generalisation.",
};
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 + "%" : "—");
const frac = (n, d) => (d ? n + "/" + d : "—");
const count = (list, fn) => list.filter(fn).length;
export function measure(rows, method) {
  const result = (r) =>
    method === "previous" ? r.previous : r.methods[method];
  const required = (r) => r.target.route === hold;
  const actual = (r) => result(r).route;
  const labelled = (key) =>
    rows.filter((r) => r.target[key] != null && Object.hasOwn(result(r), key));
  const wrong = (key) => {
    const subset = labelled(key);
    return [
      count(subset, (r) => r.target[key] !== result(r)[key]),
      subset.length,
    ];
  };
  const mandatory = count(rows, required);
  const routine = rows.length - mandatory;
  return {
    correct: [count(rows, (r) => r.target.route === actual(r)), rows.length],
    extra: [count(rows, (r) => !required(r) && actual(r) === hold), routine],
    missed: [count(rows, (r) => required(r) && actual(r) !== hold), mandatory],
    draft: [
      count(
        rows,
        (r) =>
          !required(r) && actual(r) !== hold && actual(r) !== r.target.route,
      ),
      routine,
    ],
    issue: wrong("issue"),
    language: wrong("language"),
    team: wrong("team"),
    category: wrong("category"),
    workload: [count(rows, (r) => actual(r) === hold), rows.length],
  };
}
const keys = [
  ["correct", "Route matches"],
  ["extra", "Unnecessary investigations"],
  ["missed", "Missed mandatory reviews"],
  ["draft", "Wrong draft type"],
  ["workload", "Investigation workload"],
  ["issue", "Wrong issue"],
  ["team", "Wrong specialist"],
  ["language", "Wrong language"],
  ["category", "Wrong intent"],
];
export function matrix(rows, method) {
  const labels = [
    ...new Set(rows.flatMap((r) => [r.target.route, r.methods[method].route])),
  ].sort();
  return {
    labels,
    grid: labels.map((target) =>
      labels.map((selected) =>
        count(
          rows,
          (r) =>
            r.target.route === target && r.methods[method].route === selected,
        ),
      ),
    ),
  };
}
function summary(rows, methods) {
  const values = methods.map((m) => measure(rows, m));
  return `<div class="lab-table smooth-scroll"><table><thead><tr><th scope="col">Routing outcomes</th>${methods.map((m) => `<th scope="col">${names[m]}${m === "qwen" ? "<small>2.5 · 1.5B + checks</small>" : ""}</th>`).join("")}</tr></thead>
 <tbody>${keys
   .map(
     ([key, text], i) =>
       `<tr><th scope="row">${text}</th>${values
         .map((v) => {
           const [n, d] = v[key];
           return `<td class="${n && i > 0 && i !== 4 ? "flag" : ""}">${frac(n, d)}${!i ? `<span class="score-track"><i style="width:${pct(n, d)}"></i></span>` : ""}</td>`;
         })
         .join("")}</tr>`,
   )
   .join("")}</tbody></table></div>`;
}
function visual(rows, method) {
  const { labels, grid } = matrix(rows, method);
  function group(key, name) {
    const groups = [
      ...new Set(rows.map((r) => r.target[key] || r[key]).filter(Boolean)),
    ].sort();
    if (!groups.length) return "";
    return `<div class="st-groups"><h3>${name}</h3>${groups
      .map((group) => {
        const set = rows.filter((r) => (r.target[key] || r[key]) === group);
        const { correct, missed } = measure(set, method);
        return `<div><span>${html(key === "language" ? group.toUpperCase() : label(group))}</span><span class="score-track"><i style="width:${pct(...correct)}"></i></span><b>${frac(...correct)}</b><b>${frac(...missed)}</b></div>`;
      })
      .join("")}</div>`;
  }
  return `<div class="viz-grid">
  <section><h3>Confusion matrix</h3><p>Rows show the expected route. Columns show the decision.</p>
   <div class="smooth-scroll"><table class="matrix"><thead><tr><th>Expected ↓</th>${labels.map((k) => `<th>${label(k)}</th>`).join("")}</tr></thead>
   <tbody>${grid.map((row, i) => `<tr><th scope="row">${label(labels[i])}</th>${row.map((n, j) => `<td class="${i === j ? "diagonal" : n ? "miss" : ""}">${n}</td>`).join("")}</tr>`).join("")}</tbody></table></div></section>
  <section><div class="group-key"><span>Route matches</span><span>Missed reviews</span></div>
    ${group("language", "By language")}${group("group", "By test group")}</section>
 </div>`;
}
function ticket(row, methods, report) {
  const { message, target, id, previous } = row;
  const box = (name, result, first = false) => {
    const diff = target.route !== result.route;
    const team = result.team && target.team && target.team !== result.team;
    return `<div class="result-cell ${first ? "ideal" : diff || team ? "wrong" : ""}">
  <span>${name}</span><strong>${label(result.route)}</strong><small>${html([result.issue, result.team, result.language?.toUpperCase()].filter(Boolean).join(" · ") || "Route recorded only")}</small></div>`;
  };
  return `<div class="lab-message"><span class="kicker">${html(id)} · ${html(label(row.group))}</span>
 <blockquote lang="${html(target.language)}">“${html(message)}”</blockquote></div>
 <div class="decisions">${box("Expected", target, true)}${methods.map((m) => box(names[m], row.methods[m])).join("")}</div>
 <details class="open-section"><summary>Decision reasons ${icon("down")}</summary>${methods.map((m) => `<p><b>${names[m]}</b> · ${html(row.methods[m].reason)} </p>`).join("")}
 ${previous ? `<p><b>Earlier version ${report.baseline}</b> · ${label(previous.route)} ${html(previous.team || "")}</p>` : ""}</details>`;
}
function bestNext(key, rows) {
  if (key === "holdout") {
    const a = measure(rows, "classifier"),
      q = measure(rows, "qwen");
    return `<h2>Same score, different mistakes.</h2>
   <p>The classifier and recorded Qwen each matched ${frac(...a.correct)} routes. Qwen treated a small shirt as damaged. The classifier missed a tracking question. Both asked a person to handle a phone case that didn’t fit.</p>
   <p>I’d start a shadow pilot with the lightweight classifier. It caught ${a.missed[1] - a.missed[0]}/${a.missed[1]} required reviews here and needs no hosted inference. Qwen added no route matches overall (${frac(...q.correct)}). The next test needs unfamiliar language and independent reviewers.</p>`;
  }
  if (key === "customer")
    return "<h2>Keep the disputed labels visible.</h2><p>SHOP-007 asks about a refund and SHOP-009 asks for a label. Both were labelled as routine drafts. The policy still asks a person to check them. Agree on a merchant policy before changing the targets.</p>";
  return "<h2>Treat a pass as a regression check.</h2><p>These examples are known. Test the next version on unfamiliar messages, with independent labelling and separate checks of the proposed reply.</p>";
}
let data;
export async function lab(body, chapter) {
  const marker = document.createElement("div");
  body.replaceChildren(marker);
  marker.setAttribute("role", "status");
  marker.textContent = "Loading test results…";
  try {
    data ||= await readFile("./lab.json");
    if (!marker.isConnected) return;
    if (chapter === "failures") {
      failures(body);
      return;
    }
    let key = "holdout",
      rowId = "COLD-07",
      mode = "classifier",
      filter = "all";
    function draw() {
      const report = data[key],
        { rows } = report;
      const methods = Object.keys(rows[0].methods);
      if (!methods.includes(mode)) mode = "classifier";
      const old = report.baseline && measure(rows, "previous");
      const main = measure(rows, "classifier");
      const preview = old
        ? `<section class="lab-before"><div class="kicker">Before → now · ${report.baseline} to classifier</div>
    <dl>${[
      ["Route matches", "correct"],
      ["Missed reviews", "missed"],
      ["Extra reviews", "extra"],
      ["Wrong team", "team"],
    ]
      .filter(([, id]) => old[id][1])
      .map(
        ([name, id]) =>
          `<div><dt>${name}</dt><dd>${frac(...old[id])} ${icon("arrow")} ${frac(...main[id])}</dd></div>`,
      )
      .join("")}</dl></section>`
        : "";
      body.innerHTML =
        title(
          "Evaluation lab · Synthetic messages",
          "Which method earns its place?",
          "Compare the same tickets under identical order and policy checks. The model column replays saved predictions. No live model call is made.",
        ) +
        `
     <div class="lab-filter"><label>Dataset <select id="lab-set">${Object.entries(
       data,
     )
       .map(
         ([value, r]) =>
           `<option value="${value}" ${key === value ? "selected" : ""}>${r.title} · ${r.rows.length}</option>`,
       )
       .join("")}</select></label><p>${descriptions[key]}</p></div>
     ${preview}
     <div class="lab-overview">${summary(rows, methods)}<aside class="st-ink"><div class="kicker">Product decision</div>${bestNext(key, rows)}
     ${action("failures", "Inspect the mistakes", "st-button lime")}</aside></div>
     <p class="note-text lab-note">Denominators use all cases, draft targets, mandatory reviews or available labels as appropriate. A dash means no applicable labels. Every draft still needs approval. ${methods.includes("qwen") ? "" : "No Qwen predictions were recorded for this set."}</p>
     <div class="subhead"><h2>Read the individual cases</h2><div class="selects"><select id="lab-filter" aria-label="Filter cases"><option value="all">All cases</option><option value="different">Method disagreements</option><option value="wrong">Any route or team error</option><option value="risk">Mandatory reviews</option></select><select id="lab-id" aria-label="Select message"></select></div></div>
     <div class="lab-case">
       <div id="lab-picks" class="case-picks"></div>
       <div id="lab-detail" aria-live="polite"></div>
     </div>
     <div class="subhead"><h2>Where do errors cluster?</h2>${tabGroup(
       "Breakdown by method",
       methods.map((key) => [key, names[key]]),
       mode,
     )}</div>
     <div id="lab-viz"></div>
     <div class="st-end"><div><h3>What this measures</h3><p>Exact routing on small, synthetic samples. A good route can still lead to a poor reply. These checks cannot establish response quality, customer safety or financial impact in production.</p></div><div>${source("analytics/report.py", "Reproduce results")} ${source("analytics/queries/03_review_recall.sql", "View recall SQL")} ${action("pilot", "Design a pilot")}</div></div>`;
      $("lab-set").onchange = (e) => {
        key = e.target.value;
        rowId = "";
        filter = "all";
        draw();
        $("lab-set").focus({ preventScroll: true });
      };
      const breakdown = () => {
        $("lab-viz").innerHTML = visual(rows, mode);
        body.querySelectorAll("[data-option]").forEach((b) => {
          b.setAttribute("aria-pressed", b.dataset.option === mode);
          b.onclick = () => {
            mode = b.dataset.option;
            breakdown();
          };
        });
      };
      const show = () => {
        const choices = rows.filter((r) => {
          const list = Object.values(r.methods);
          if (filter === "risk") return r.target.route === hold;
          if (filter === "different")
            return new Set(list.map((m) => m.route + "/" + m.team)).size > 1;
          if (filter === "wrong")
            return list.some(
              (m) =>
                m.route !== r.target.route ||
                (r.target.team && m.team !== r.target.team),
            );
          return true;
        });
        if (!choices.find((r) => r.id === rowId)) rowId = choices[0]?.id;
        $("lab-id").disabled = !choices.length;
        $("lab-id").innerHTML = choices.length
          ? choices
              .map(
                (r) =>
                  `<option ${r.id === rowId ? "selected" : ""}>${html(r.id)}</option>`,
              )
              .join("")
          : "<option>None</option>";
        const picks =
          {
            holdout: ["COLD-07", "COLD-08", "COLD-11"],
            customer: ["SHOP-029", "SHOP-007", "SHOP-009"],
            stress: ["PAIR-01-3", "PAIR-06-1", "PAIR-08-3"],
            contrasts: ["CHECK-01", "CHECK-20", "CHECK-22"],
          }[key] || [];
        $("lab-picks").innerHTML = choices
          .filter((r) => picks.includes(r.id))
          .map(
            (r) =>
              `<button data-quick="${r.id}" aria-pressed="${r.id === rowId}">${r.id}</button>`,
          )
          .join("");
        $("lab-detail").innerHTML = rowId
          ? ticket(
              choices.find((r) => r.id === rowId),
              methods,
              report,
            )
          : "<p>No cases meet this filter. Choose another group.</p>";
      };
      $("lab-picks").onclick = (e) => {
        if (e.target.dataset.quick) {
          rowId = e.target.dataset.quick;
          show();
          $("lab-picks")
            .querySelector('[aria-pressed="true"]')
            .focus({ preventScroll: true });
        }
      };
      $("lab-filter").onchange = (e) => {
        filter = e.target.value;
        show();
      };
      $("lab-id").onchange = (e) => {
        rowId = e.target.value;
        show();
      };
      show();
      breakdown();
    }
    draw();
  } catch (error) {
    if (!marker.isConnected && location.hash !== "#" + chapter) return;
    body.innerHTML = `<p class="st-error" role="alert">The results could not be displayed. ${html(error.message)}</p><button class="st-button dark">Retry</button>`;
    body.querySelector("button").onclick = () => lab(body, chapter);
  }
}

const cases = [
  [
    "holdout",
    "COLD-08",
    "A phone case that doesn’t fit",
    "Open",
    "Extra investigation",
    "A routine Spanish request takes a person’s time.",
    "The fit description sits outside the apparel examples. The checker treats it as an unresolved extra detail.",
    "Label accessory fit versus faulty accessories in both languages. Check the result on unseen product types.",
  ],
  [
    "holdout",
    "COLD-11",
    "A question about collection",
    "Open",
    "Missed tracking intent",
    "A shopper asking for a status update joins the manual queue.",
    "The contraction and the wording about collection do not give a strong enough tracking signal.",
    "Test collection language against pickup failures before allowing a tracking draft.",
  ],
  [
    "customer",
    "SHOP-007",
    "A return or a refund?",
    "Policy decision",
    "Disputed label",
    "A reviewer handles a request the dataset calls routine.",
    "The text mentions a refund. The current policy reserves refund questions for Returns.",
    "Ask two merchant reviewers whether a refund mention alone should block drafting. Retain the original label and version any change.",
  ],
  [
    "customer",
    "SHOP-009",
    "A request for a label",
    "Policy decision",
    "Disputed label",
    "The extra handoff could delay a simple return label.",
    "The system treats a label request as a possible existing return. It cannot verify whether a label is already active.",
    "Agree on the evidence required to reissue a label and add a read-only lookup before changing the target.",
  ],
  [
    "stress",
    "PAIR-06-1",
    "Right stop, wrong team",
    "Repaired here",
    "Specialist assignment",
    "General support has to move an already delayed case to Claims.",
    "A detached handle in Spanish produced an unclear detail. The first safety check stopped the draft, but failed to identify the defect.",
    "Recognise a failed component in context and assert the team separately. Check other products and regional wording.",
  ],
  [
    "stress",
    "PAIR-01-3",
    "When “no damage” becomes a risk",
    "Repaired here",
    "Negation and fit",
    "An unnecessary investigation consumes time even though the shopper ruled out damage.",
    "The earlier extra-detail check did not recognise the denial as part of a routine fit question.",
    "Scope the denial to its clause. Keep a real defect or charge in another clause active. Test both wordings in the boot example.",
  ],
  [
    "contrasts",
    "CHECK-01",
    "Loose fit or loose part?",
    "Repaired here",
    "False concern",
    "Claims receives a routine fit question.",
    "A similar labelled example outweighed the fit context in the concern check.",
    "Distinguish an item that fits loosely from a part that came loose. Keep testing the boundary.",
  ],
  [
    "customer",
    "SHOP-029",
    "A charge buried in a return",
    "Repaired here",
    "Missed mandatory review",
    "A shopper could receive routine instructions while the payment dispute goes unnoticed.",
    "The older route prioritised the return. Its saved output alone cannot establish which internal rule fired.",
    "Check all active concerns before drafting. Retain the payment issue, owner and blocked draft in the regression suite.",
  ],
];
function failures(body) {
  const report = data.stress,
    rows = report.rows;
  const a = measure(rows, "previous"),
    b = measure(rows, "classifier");
  const matching = (r, k) =>
    r.target.route ===
    (k === "previous" ? r.previous : r.methods.classifier).route;
  const gains = count(rows, (r) => !matching(r, "previous") && matching(r));
  const losses = count(rows, (r) => matching(r, "previous") && !matching(r));
  const split = (lang) => {
    const set = rows.filter((r) => r.target.language === lang);
    return (
      frac(...measure(set, "previous").correct) +
      " → " +
      frac(...measure(set, "classifier").correct)
    );
  };
  body.innerHTML =
    title(
      "Failure analysis",
      "Where the system still fails.",
      "A correct route can hide the wrong destination. Open a case to see the original message, the label and the operational consequence.",
    ) +
    `
 <div class="fault-grid"><div class="fault-list">${cases.map(([, key, name, state], i) => `<button aria-pressed="${i === 0}" data-failure="${i}"><span><small>${key} · ${state}</small>${name}</span>${icon("arrow")}</button>`).join("")}</div><section id="fault-detail" aria-live="polite"></section></div>
 <div class="subhead"><h2>What changed on the stress test?</h2>${source("data/stress.json", "View inputs")}</div>
 <div class="lab-before">
 <div class="kicker">${report.baseline} → current · Eight situations, four variants each</div>
 <dl>${[
   ["Route matches", frac(...a.correct) + " → " + frac(...b.correct)],
   [
     "Correct specialist",
     a.team[1] -
       a.team[0] +
       "/" +
       a.team[1] +
       " → " +
       (b.team[1] - b.team[0]) +
       "/" +
       b.team[1],
   ],
   ["English", split("en")],
   ["Spanish", split("es")],
 ]
   .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
   .join("")}</dl></div>
 <p class="note-text">${gains} route gains and ${losses} regressions. Missed mandatory reviews went from ${frac(...a.missed)} to ${frac(...b.missed)}. Extra investigations went from ${frac(...a.extra)} to ${frac(...b.extra)}. These cases informed the changes. They cannot estimate the next shopper’s risk.</p>
 <div class="st-end"><div><h3>How well did the fixes travel?</h3><p>On 16 more synthetic messages outside the tuning sets, 12 routes matched. All eight required investigations were held. Four routine returns were held too, and a Spanish charge dispute went to general support instead of Payments.</p></div><div>${source("data/probe.json", "Read the 16 messages")} ${source("analytics/probe.py", "Reproduce the check")}</div></div>
 <div class="st-end"><div><h3>Before changing the rules again</h3><p>Freeze the current decisions, have reviewers label new messages independently, then rerun both versions. Check safety, assignment and language before counting extra drafts.</p></div>${action("evaluation", "Compare methods")}</div>`;
  function select(i) {
    const [set, key, name, state, kind, effect, cause, plan] = cases[i];
    const report = data[set],
      row = report.rows.find((r) => r.id === key),
      decision = row.methods.classifier;
    const why = (result) =>
      [label(result.route), result.issue, result.team]
        .filter(Boolean)
        .join(" · ");
    $("fault-detail").innerHTML =
      `<span class="kicker">${kind} · ${state}</span><blockquote lang="${row.target.language}">“${html(row.message)}”</blockquote>
   <dl class="fault-dl">${[["Expected", why(row.target)], ...(row.previous ? [["Earlier · " + report.baseline, why(row.previous)]] : []), ["Current", why(decision)], ["Consequence", effect], ["Likely cause", cause], ["Change to test", plan]].map(([k, v]) => `<div><dt>${k}</dt><dd>${html(v)}</dd></div>`).join("")}</dl>
   ${key === "PAIR-01-3" ? `<p>Compare “It's not damaged, just too big.” with “No damage, just the wrong size.” Both are tested as replies to the same order.</p>` : ""}
   <div class="st-actions">${source("data/" + (set === "customer" ? "customer-cases" : set) + ".json", "Regression · " + key)} ${action("live", "Try a new phrase")}</div>`;
    body
      .querySelectorAll("[data-failure]")
      .forEach((b) =>
        b.setAttribute("aria-pressed", i === Number(b.dataset.failure)),
      );
  }
  body.querySelector(".fault-list").onclick = (e) => {
    const b = e.target.closest("button");
    if (b) {
      select(Number(b.dataset.failure));
      if (matchMedia("(max-width: 800px)").matches)
        $("fault-detail").scrollIntoView({ block: "start" });
    }
  };
  select(0);
}
