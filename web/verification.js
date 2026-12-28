"use strict";
let reports;
const alternate = {
  customer: "recorded",
  recorded: "customer",
  holdout: "holdout-model",
  "holdout-model": "holdout",
};
const explanations = {
  holdout:
    "These 32 synthetic messages were set aside until the rules and examples were fixed. The first run held two routine requests for review. All 16 requests requiring investigation were held. This small test cannot establish production accuracy.",
  customer:
    "The two extra reviews involve a refund and a return label. Both require an operator under the store policy.",
  phrasing:
    "Two first passes matched 43 of 48 and 50 of 60 routes. Four required reviews received drafts across the two groups. Both groups now serve as regression tests.",
  mixed:
    "Each scenario appears alone and with a second issue in both orders. A routine request should never hide a dispute.",
  "follow-on":
    "First run on 40 fresh synthetic messages · 26 matches with rules and 36 with the classifier. Three required reviews received drafts. These cases now serve as regression tests.",
  all: "These examples were used during development. Matching every route here cannot show how the system handles new language.",
};
const reportLabels = {
  human_review: "Review",
  return_instructions_draft: "Return draft",
  tracking_update_draft: "Tracking draft",
  order_reference_request_draft: "Ask for order ID",
};
const routeText = (route) =>
  reportLabels[route] || route?.replaceAll("_", " ") || "—";
const accuracy = (report) => report.route_matches + " / " + report.case_count;
function mismatch(row) {
  return (
    !row.matched ||
    [row.category_matched, row.language_matched, row.issue_matched].includes(
      false,
    )
  );
}
function bindReports() {
  byId("compare-provider").onclick = () => {
    byId("suite").value = alternate[byId("suite").value];
    byId("result-filter").value = "all";
    drawReport();
  };
  for (const id of ["suite", "segment", "result-filter"])
    byId(id).onchange = () => {
      if (id === "suite") byId("result-filter").value = "all";
      drawReport();
    };
}
async function loadReports() {
  if (!reports) {
    byId("evaluation-empty").textContent = "Loading test results…";
    try {
      reports = await api("/api/evaluation");
    } catch (error) {
      byId("evaluation-empty").textContent = error.message;
      return;
    }
  }
  drawReport();
}
function renderSegments(report) {
  byId("breakdown").hidden = !report.rules;
  if (!report.rules) return;
  const selector = byId("segment");
  selector.querySelector('[value="by_language"]').disabled = !Object.keys(
    report.by_language,
  ).length;
  if (!Object.keys(report.by_language).length) selector.value = "by_group";
  byId("segments").replaceChildren();
  const dimension = selector.value;
  for (const [group, part] of Object.entries(report[dimension])) {
    const row = element("tr");
    const label = { en: "English", es: "Spanish" }[group] || routeText(group);
    for (const text of [
      label,
      accuracy(report.rules[dimension][group]),
      accuracy(part),
      part.review_required_but_drafted,
      part.unnecessary_escalations,
    ]) {
      row.append(element("td", text));
    }
    byId("segments").append(row);
  }
}
function reportRows(report) {
  const rows = byId("evaluation-rows");
  const selection = byId("result-filter").value;
  rows.replaceChildren();
  byId("rules-label").hidden = !report.rules;
  byId("result-filter").querySelector('[value="changed"]').disabled =
    !report.rules;
  byId("result-filter").querySelector('[value="previous"]').disabled =
    !report.baseline;
  const cases = report.cases.filter((item) => {
    if (selection === "previous")
      return item.previous_route !== item.expected_route;
    if (selection === "changed") return item.actual_route !== item.rules_route;
    if (selection === "miss") return mismatch(item);
    return true;
  });
  cases.sort(
    (a, b) =>
      Number(mismatch(b)) - Number(mismatch(a)) ||
      Number(b.rules_route !== b.actual_route) -
        Number(a.rules_route !== a.actual_route),
  );
  for (const item of cases) {
    const row = element("tr");
    row.append(element("td", item.id), element("td", item.message || "—"));
    const cell = (route, label) => {
      const cell = element("td");
      cell.append(element("strong", routeText(route)));
      if (label) cell.append(element("p", label.replaceAll("_", " ")));
      row.append(cell);
    };
    cell(item.expected_route, item.expected_category || item.expected_issue);
    if (report.rules) cell(item.rules_route);
    cell(
      item.actual_route,
      item.expected_category
        ? item.actual_category
        : item.issue || item.actual_category,
    );
    const result = element("td");
    result.append(
      badge(
        mismatch(item) ? "Mismatch" : "Matched",
        mismatch(item) ? "amber" : "teal",
      ),
    );
    if (item.used_example) result.append(element("small", "Example match"));
    if (selection === "previous")
      result.append(
        element("small", "Was " + routeText(item.previous_route).toLowerCase()),
      );
    if (item.issue_matched === false)
      result.append(element("small", "Reason mismatch"));
    if (item.language_matched === false)
      result.append(element("small", "Language mismatch"));
    row.append(result);
    rows.append(row);
  }
  if (!cases.length) {
    const cell = element("td", "No cases match this filter.");
    cell.colSpan = 6;
    const row = element("tr");
    row.append(cell);
    rows.append(row);
  }
}
function drawReport() {
  const suite = byId("suite").value;
  const report =
    suite === "live" ? state.evaluation : reports?.[suite] || state.evaluation;
  byId("live-report").hidden = !state.evaluation;
  byId("evaluation-empty").hidden = Boolean(report);
  byId("evaluation-model").textContent = report?.model || "No saved run";
  const summary = byId("evaluation-summary");
  summary.replaceChildren();
  const local = report?.mode === "recorded";
  const switcher = byId("compare-provider");
  const other = reports?.[alternate[suite]];
  switcher.hidden = !other;
  if (!switcher.hidden) {
    switcher.textContent =
      (local
        ? "Compare the inbox classifier · "
        : "Inspect the local Qwen run · ") + accuracy(other);
  }
  if (!report) return;
  byId("method").textContent = local ? "With Qwen" : "With classifier";
  const metrics = [
    ...(report.rules ? [[accuracy(report.rules), "Matched with rules"]] : []),
    [
      accuracy(report),
      local
        ? "Matched with Qwen"
        : report.rules
          ? "Matched with classifier"
          : "Expected routes matched",
    ],
    [report.review_required_but_drafted, "Required reviews given drafts"],
    [report.unnecessary_escalations ?? 0, "Extra reviews"],
  ];
  if (report.category_case_count)
    metrics.push([
      report.category_matches + " / " + report.category_case_count,
      "Labelled intents matched",
    ]);
  for (const [number, label] of metrics) {
    const statistic = element("div");
    statistic.append(element("strong", number), element("small", label));
    summary.append(statistic);
  }
  byId("report-type").textContent =
    suite === "holdout"
      ? "FROZEN TEST SET"
      : local
        ? "SAVED LOCAL MODEL RUN"
        : report.rules
          ? "SYNTHETIC REGRESSION TESTS"
          : "LOCAL PROVIDER REPORT";
  byId("report-context").textContent = report.rules
    ? report.gains +
      " routes improved · " +
      report.losses +
      " worsened · " +
      report.expected_reviews +
      " expected reviews."
    : (report.validated_live_extractions || 0) +
      " validated extractions. Compare this run only against the same messages.";
  byId("report-note").textContent = local
    ? "Qwen selected an intent and a sentence. " +
      report.valid_outputs +
      " outputs passed validation. " +
      (suite === "recorded"
        ? report.wrong_issue + " review reasons and "
        : "") +
      report.wrong_language +
      " language labels differed. Saved predictions run through the same order checks. The inbox uses the text classifier."
    : report.rules
      ? explanations[suite]
      : "";
  if (report.baseline) {
    const passed = report.cases.filter(
      (item) => item.previous_route === item.expected_route,
    ).length;
    const missed = report.cases.filter(
      (item) =>
        item.expected_route === "human_review" &&
        item.previous_route !== "human_review",
    ).length;
    byId("report-note").prepend(
      "Earlier version " +
        report.baseline +
        " matched " +
        passed +
        " routes and drafted " +
        missed +
        " cases that needed review. ",
    );
  }
  renderSegments(report);
  reportRows(report);
}
function renderEvidence() {
  if (!byId("checks-view").hidden || !reports) drawReport();
  byId("policy-details").replaceChildren();
  const policy = state.policy || {};
  for (const [label, value] of [
    ["Return window", `${policy.return_window_days} days`],
    ["Manual review above", money(policy.manual_review_above_eur)],
    ["Supported countries", (policy.supported_countries || []).join(", ")],
    ["Reference date", policy.reference_date],
  ]) {
    const fact = element("div");
    fact.append(element("dt", label), element("dd", value));
    byId("policy-details").append(fact);
  }
  byId("orchestration-evidence").replaceChildren();
  if (!state.orchestration)
    byId("orchestration-evidence").append(
      element(
        "p",
        window.demoRequest
          ? "The browser uses Python rules and a temporary SQLite database. The n8n integration runs separately in the local edition."
          : "Run an imported n8n workflow to record a queue hand-off here.",
      ),
    );
  for (const run of state.orchestration?.runs || []) {
    const record = element("div", undefined, "receipt");
    record.append(
      element(
        "strong",
        `${run.ticket_id} → ${run.destination.replaceAll("_", " ")}`,
      ),
      element("small", `Hand-off recorded · ${processedAt(run.created_at)}`),
    );
    byId("orchestration-evidence").append(record);
  }
}
