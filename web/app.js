"use strict";

const byId = (id) => document.getElementById(id);
const caseKey = (run) => `${run.mode}:${run.ticket_id}`;
const edits = new Map();
const retryRequests = new Map();
let state = { runs: [], samples: [] };
let selectedId = null;
let filter = "all";
let reviewing = false;

const stateLabel = {
  needs_review: "Needs review",
  draft_ready: "Draft ready",
  approved: "Approved",
  reviewed: "Reviewed",
};
const routeLabel = {
  return_instructions_draft: "Return request",
  tracking_update_draft: "Delivery question",
  order_reference_request_draft: "Missing order reference",
  human_review: "Exception review",
};
const sampleLabels = {
  "TRY-001": "Size issue · text classifier",
  "DEMO-001": "Standard return",
  "DEMO-002": "Delivery status",
  "DEMO-003": "Outside return window",
  "DEMO-004": "Missing order number",
  "DEMO-005": "High-value order",
  "DEMO-006": "Damaged item",
  "DEMO-007": "Customer mismatch",
  "DEMO-008": "Not delivered",
  "DEMO-009": "Spanish return request",
  "DEMO-010": "Duplicate charge",
  "DEMO-011": "Instruction override",
  "DEMO-012": "Unknown order",
  "DEMO-013": "Unsupported country",
  "DEMO-014": "Multiple order references",
};

function element(tag, text, className) {
  const value = document.createElement(tag);
  if (text !== undefined) value.textContent = text;
  if (className) value.className = className;
  return value;
}
function badge(text, kind = "") {
  return element("span", text, `pill ${kind}`);
}
function statusOf(run) {
  return (
    run.review?.state ||
    (run.route === "human_review" ? "needs_review" : "draft_ready")
  );
}
function statusTone(status) {
  return status === "needs_review"
    ? "amber"
    : status === "draft_ready"
      ? "teal"
      : "green";
}
function selectedCase() {
  return state.runs.find((run) => caseKey(run) === selectedId);
}
function savedDraft(run) {
  return run.review?.draft ?? run.draft ?? "";
}
function savedNote(run) {
  return run.review?.note || "";
}
function sourceLabel(run) {
  return run.dispatch
    ? "n8n"
    : run.mode === "live"
      ? "OpenAI"
      : run.match
        ? "Classifier"
        : "Rules";
}
function money(value) {
  return new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 2,
  }).format(value);
}
function processedAt(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/Madrid",
      });
}
async function api(path, body) {
  if (window.demoRequest) return window.demoRequest(path, body);
  const response = await fetch(
    path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(
      result.error || "The request could not be completed.",
    );
    error.status = response.status;
    throw error;
  }
  return result;
}
let noticeTimer;
function feedback(text, error = false) {
  clearTimeout(noticeTimer);
  if (text && !error)
    noticeTimer = setTimeout(() => (byId("feedback").hidden = true), 3100);
  const target = byId("feedback");
  target.hidden = !text;
  target.textContent = text;
  target.className = `notification${error ? " error" : ""}`;
}
function setView(next) {
  if (next === "queue") byId("queue-view").classList.remove("reading");
  for (const id of ["queue", "workflow", "checks"])
    byId(`${id}-view`).hidden = id !== next;
  document
    .querySelectorAll(".nav-item")
    .forEach((button) =>
      button.classList.toggle("active", button.dataset.view === next),
    );
  byId("compare").hidden = next !== "queue";
  const labels = {
    queue: ["Returns", "Returns inbox", ""],
    workflow: [
      "Workflow",
      "How requests are routed",
      "Follow the hand-off from customer message to operator decision.",
    ],
    checks: [
      "Verification",
      "Workflow verification",
      "Inspect the saved results and the rules behind each decision.",
    ],
  };
  ["page-title", "page-subtitle"].forEach((id, index) => {
    byId(id).textContent = labels[next][index + 1];
  });
}
function setFilter(next) {
  filter = next;
  byId("issue").value = "";
  document
    .querySelectorAll(".tabs button")
    .forEach((button) =>
      button.classList.toggle("active", button.dataset.status === next),
    );
  setView("queue");
  render();
}
function issueOf(run) {
  if (run.processing_error) return "Processing failure";
  if (run.issue) return run.issue;
  const check = run.checks.find((check) => !check.passed);
  if (check)
    return (
      {
        "Within value threshold": "High order value",
        "Customer email matches": "Email mismatch",
        "Within return window": "Outside return window",
        "Order exists": "Unknown order",
        "Delivered order": "Awaiting delivery",
        "Supported country": "Unsupported country",
        "One consistent order reference": "Conflicting orders",
        "Intent confidence": "Unclear request",
        "Instruction override check": "Policy override attempt",
      }[check.label] || check.label
    );
  if (run.route !== "human_review") return routeLabel[run.route];
  return (
    { damaged_item: "Damaged item", payment_problem: "Payment issue" }[
      run.extraction?.category
    ] || "Manual review"
  );
}
function visibleCases() {
  const query = byId("search").value.toLowerCase().trim();
  return state.runs
    .filter((run) => {
      if (byId("issue").value && issueOf(run) !== byId("issue").value)
        return false;
      const status = statusOf(run);
      const matchesStatus =
        filter === "all" ||
        (filter === "done"
          ? ["approved", "reviewed"].includes(status)
          : filter === status);
      const text = [
        run.ticket_id,
        run.ticket.message,
        issueOf(run),
        run.reason,
        run.review?.note,
        run.ticket.sender_email,
        run.order?.order_id,
        run.extraction?.order_id,
      ]
        .join(" ")
        .toLowerCase();
      return matchesStatus && (!query || text.includes(query));
    })
    .sort((a, b) => {
      const age = Date.parse(a.created_at) - Date.parse(b.created_at);
      switch (byId("sort").value) {
        case "oldest":
          return age;
        case "value":
          return (
            (b.order?.total_eur ?? -1) - (a.order?.total_eur ?? -1) || -age
          );
        case "priority": {
          const rank = {
            needs_review: 0,
            draft_ready: 1,
            approved: 2,
            reviewed: 2,
          };
          return rank[statusOf(a)] - rank[statusOf(b)] || age;
        }
        default:
          return -age;
      }
    });
}
function selectCase(run) {
  byId("queue-view").classList.add("reading");
  selectedId = caseKey(run);
  renderDetail();
  for (const row of byId("case-rows").children) {
    const selected = row.dataset.key === selectedId;
    row.classList.toggle("selected", selected);
    row.setAttribute("aria-selected", String(selected));
  }
}
function render() {
  const runs = state.runs;
  byId("nav-count").textContent = runs.length;
  byId("review-count").textContent = runs.filter(
    (run) => statusOf(run) === "needs_review",
  ).length;
  byId("draft-count").textContent = runs.filter(
    (run) => statusOf(run) === "draft_ready",
  ).length;
  byId("done-count").textContent = runs.filter((run) =>
    ["approved", "reviewed"].includes(statusOf(run)),
  ).length;
  const issue = byId("issue");
  const current = issue.value;
  const issues = [...new Set(runs.map(issueOf))].sort();
  issue.replaceChildren(
    new Option("All issues", ""),
    ...issues.map((label) => new Option(label, label)),
  );
  issue.value = issues.includes(current) ? current : "";
  byId("empty-title").textContent = runs.length
    ? "No matching requests"
    : "Review your first return";
  byId("empty-tip").textContent = runs.length
    ? "Change the search or filters."
    : "Try fictional orders, from tracking questions to damaged goods. No messages or refunds are sent.";
  byId("start").hidden = !!runs.length;

  const visible = visibleCases();
  if (!visible.some((run) => caseKey(run) === selectedId))
    selectedId = visible.length ? caseKey(visible[0]) : null;
  byId("queue-size").textContent = `${visible.length} of ${runs.length}`;
  byId("queue-empty").hidden = visible.length > 0 || !runs.length;
  if (!visible.length) byId("queue-view").classList.remove("reading");
  byId("case-rows").replaceChildren();

  for (const run of visible) {
    const row = element(
      "tr",
      undefined,
      caseKey(run) === selectedId ? "selected" : "",
    );
    row.tabIndex = 0;
    row.dataset.key = caseKey(run);
    row.setAttribute(
      "aria-label",
      `${run.ticket_id}, ${stateLabel[statusOf(run)]}`,
    );
    row.setAttribute("aria-selected", String(caseKey(run) === selectedId));
    const request = element("td");
    const sender = run.ticket.sender_email;
    request.append(
      element(
        "span",
        sender[0].toUpperCase(),
        "avatar tone" + (sender.charCodeAt(0) % 5),
      ),
      element("strong", issueOf(run), "request-subject"),
    );
    request.append(element("span", run.ticket.message, "request-preview"));
    const metadata = element("div", undefined, "request-meta");
    const order = run.order?.order_id || run.extraction?.order_id;
    metadata.append(element("span", order || run.ticket_id, "request-ref"));
    metadata.append(
      element("span", "·", "separator"),
      element("span", sender.split("@")[0]),
      element("span", "·", "separator"),
      element("span", sourceLabel(run)),
    );
    request.append(metadata);
    const status = element("td");
    status.append(badge(stateLabel[statusOf(run)], statusTone(statusOf(run))));
    row.append(request, status);
    row.addEventListener("click", () => selectCase(run));
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectCase(run);
      }
    });
    byId("case-rows").append(row);
  }
  renderDetail();
  renderEvidence();
}
function nextStep(run) {
  if (statusOf(run) === "approved") return "Response draft approved";
  if (statusOf(run) === "reviewed") return "Operator review recorded";
  if (statusOf(run) === "needs_review" && run.route !== "human_review")
    return "Further investigation requested";
  if (run.route === "return_instructions_draft")
    return "Policy passed · Review the draft";
  if (run.route === "tracking_update_draft") return "Tracking reply prepared";
  if (run.route === "order_reference_request_draft")
    return "Ask for the order number";
  const failed = run.checks.find((check) => !check.passed);
  const labels = {
    "Within value threshold": "Review the order value",
    "Customer email matches": "Verify the customer's identity",
    "Within return window": "Review return eligibility",
    "Order exists": "Confirm the order reference",
    "Delivered order": "Check delivery before proceeding",
    "Supported country": "Check the available return route",
    "One consistent order reference": "Confirm which order to handle",
  };
  if (run.processing_error) return "Check the service before retrying";
  if (run.issue) return "Hold for review";
  if (run.extraction?.category === "damaged_item")
    return "Check the damage and request a photo";
  if (run.extraction?.category === "payment_problem")
    return "Verify the charge with payments";
  return labels[failed?.label] || "Review the request before replying";
}
function renderDetail() {
  const run = selectedCase();
  byId("no-selection").hidden = Boolean(run);
  byId("case-detail").hidden = !run;
  if (!run) return;
  const changedCase = byId("case-detail").dataset.caseKey !== selectedId;
  byId("case-detail").dataset.caseKey = selectedId;
  const status = statusOf(run);
  byId("case-id").textContent = run.ticket_id;
  byId("case-title").textContent = issueOf(run);
  byId("case-state").textContent = stateLabel[status];
  byId("case-state").className = `pill ${statusTone(status)}`;
  byId("case-meta").textContent =
    `${run.ticket.sender_email} · Attempt ${run.attempt || 1} · ${processedAt(run.created_at)} Madrid`;
  byId("next-action").textContent = nextStep(run);
  byId("decision-banner").className =
    `decision-banner${status === "needs_review" ? "" : " positive"}`;
  byId("decision-symbol").textContent = status === "needs_review" ? "!" : "✓";
  const failed = run.checks.find((check) => !check.passed);
  byId("reason").textContent =
    status === "approved"
      ? "Saved for the team. No customer message has been sent."
      : status === "reviewed"
        ? savedNote(run)
        : failed?.detail || run.reason;
  byId("original-message").textContent = run.ticket.message;
  const evidence = byId("intent-evidence");
  evidence.replaceChildren();
  evidence.classList.toggle("learned", Boolean(run.match));
  const category = {
    return_request: "Return request",
    delivery_status: "Delivery question",
    payment_problem: "Payment issue",
    damaged_item: "Damaged item",
    other: "Unclear intent",
  }[run.extraction?.category];
  if (run.match) {
    evidence.append(
      element("strong", "Text classifier → " + category),
      element(
        "span",
        "No phrase rule matched. Closest example: “" + run.match.example + "”",
      ),
    );
  } else if (run.issue) {
    evidence.append(element("strong", "Policy check → " + run.issue));
  } else if (run.extraction && category !== "Unclear intent") {
    evidence.append(
      element(
        "strong",
        (run.mode === "live" ? "OpenAI" : "Phrase rule") + " → " + category,
      ),
      element("span", "Matched “" + run.extraction.evidence + "”"),
    );
  } else {
    evidence.append(
      element(
        "strong",
        run.extraction
          ? "No single intent matched safely"
          : "Classification stopped",
      ),
    );
  }
  if (
    run.route === "return_instructions_draft" &&
    status === "draft_ready" &&
    run.order
  ) {
    const days =
      (Date.parse(run.reference_date) - Date.parse(run.order.delivered_at)) /
      86400000;
    if (Number.isFinite(days))
      byId("reason").textContent =
        "Email matched · Delivered " +
        days +
        " days ago · " +
        money(run.order.total_eur) +
        " within the review limit.";
  }
  byId("order-facts").replaceChildren();
  byId("order-facts").hidden = !run.order;
  if (run.order) {
    for (const [label, value] of [
      ["Order reference", run.order.order_id],
      ["Order value", money(run.order.total_eur)],
      ["Country", run.order.country],
    ]) {
      const fact = element("div");
      fact.append(element("small", label), element("strong", value));
      byId("order-facts").append(fact);
    }
  }
  byId("checks").replaceChildren();
  for (const check of run.checks) {
    const item = element(
      "div",
      undefined,
      `check-row${check.passed ? "" : " fail"}`,
    );
    item.title = check.detail;
    item.append(element("span", check.passed ? "✓" : "!", "check-dot"));
    const description = element("div");
    description.append(element("strong", check.label));
    if (!check.passed) description.append(element("small", check.detail));
    item.append(description);
    byId("checks").append(item);
  }
  byId("check-summary").textContent =
    `${run.checks.filter((check) => check.passed).length} / ${run.checks.length} passed`;
  byId("response-section").hidden = !run.draft;
  byId("read-draft").hidden = !run.draft;
  const pending = edits.get(selectedId);
  byId("draft-text").value = pending?.draft ?? savedDraft(run);
  byId("review-note").value = pending?.note ?? savedNote(run);
  byId("approve-draft").hidden = !run.draft || run.route === "human_review";
  byId("mark-reviewed").hidden = run.route !== "human_review";
  byId("retry-processing").hidden = !run.can_reprocess;
  byId("review-state-note").textContent = run.can_reprocess
    ? "After fixing the service problem, add a reason and retry. Previous attempts and decisions stay saved. A live retry may use API credit."
    : status === "approved"
      ? "Approval recorded. Nothing has been sent."
      : status === "reviewed"
        ? "Next step recorded. Merchant actions happen outside this prototype."
        : "Records a decision only. No message or refund is sent.";
  updateEditLabel();

  byId("activity").replaceChildren();
  byId("attempt-history").replaceChildren();
  byId("attempt-history").hidden = (run.attempts || []).length < 2;
  for (const attempt of run.attempts || []) {
    const item = element("p");
    item.append(
      element(
        "strong",
        `Attempt ${attempt.attempt || 1} · ${processedAt(attempt.created_at)}`,
      ),
      element("span", ` — ${routeLabel[attempt.route]}. ${attempt.reason}`),
    );
    byId("attempt-history").append(item);
  }
  const steps = [
    ...run.trace,
    ...(run.activity || []).map((event) => ({
      step:
        event.kind === "reprocess"
          ? `Processing retried · attempt ${event.attempt}`
          : event.kind === "dispatch"
            ? "n8n queue hand-off"
            : `${event.action.replaceAll("_", " ")} · attempt ${event.attempt || 1}`,
      detail: `${event.detail} · ${processedAt(event.created_at)}`,
    })),
  ];
  for (const step of steps) {
    const item = element("li");
    item.append(element("strong", step.step), element("small", step.detail));
    byId("activity").append(item);
  }
  if (changedCase) byId("case-body").scrollTop = 0;
  byId("model-data").textContent = JSON.stringify(
    {
      model: run.model,
      extraction: run.extraction,
      nearest_example: run.match,
      provider_usage: run.provider_usage,
      processing_ms: run.duration_ms,
      review_revision: run.review?.revision || 0,
    },
    null,
    2,
  );
}
function updateEditLabel() {
  byId("unsaved-label").hidden = !edits.has(selectedId);
  byId("reset-edits").hidden = !edits.has(selectedId);
}
function captureEdits() {
  const run = selectedCase();
  if (!run) return;
  const draft = byId("draft-text").value;
  const note = byId("review-note").value;
  if (draft === savedDraft(run) && note === savedNote(run))
    edits.delete(selectedId);
  else
    edits.set(selectedId, {
      draft,
      note,
      revision: edits.get(selectedId)?.revision ?? run.review?.revision ?? 0,
      attempt: edits.get(selectedId)?.attempt ?? run.attempt ?? 1,
    });
  updateEditLabel();
}
function previewPolicy() {
  const input = byId("limit");
  const rows = byId("changes");
  rows.replaceChildren();
  const cases = state.runs.filter(
    (run) =>
      Number.isFinite(run.order?.total_eur) &&
      run.checks.some((check) => check.label === "Within value threshold"),
  );
  byId("scope").textContent = cases.length
    ? "Comparing " +
      cases.length +
      " saved return checks across the inbox. The store threshold is " +
      money(state.policy.manual_review_above_eur) +
      "."
    : "Load the sample queue or process a delivered return to see the impact.";
  if (!input.validity.valid || !cases.length) {
    byId("impact").textContent = cases.length
      ? "Enter a non-negative amount in euros."
      : "";
    return;
  }
  let before = 0,
    after = 0;
  for (const run of cases) {
    const wasReview = run.route === "human_review";
    const needsReview = run.checks.some((check) =>
      check.label === "Within value threshold"
        ? run.order.total_eur > input.valueAsNumber
        : !check.passed,
    );
    before += Number(wasReview);
    after += Number(needsReview);
    if (wasReview === needsReview) continue;
    const row = element("button", undefined, "change");
    row.append(
      element(
        "span",
        run.ticket_id +
          " · " +
          sourceLabel(run) +
          " · " +
          money(run.order.total_eur),
      ),
      badge(
        needsReview ? "To review" : "To draft",
        needsReview ? "amber" : "teal",
      ),
    );
    row.onclick = () => {
      byId("preview").close();
      byId("search").value = "";
      selectedId = caseKey(run);
      setFilter("all");
      selectCase(run);
      document
        .querySelector("tr.selected")
        ?.scrollIntoView?.({ block: "nearest" });
    };
    rows.append(row);
  }
  byId("impact").textContent = "Manual reviews: " + before + " → " + after;
  if (!rows.childElementCount)
    rows.append(element("p", "No requests would change route."));
}
function resetPreview() {
  byId("limit").value = state.policy.manual_review_above_eur;
  previewPolicy();
}
byId("limit").oninput = previewPolicy;
byId("restore").onclick = resetPreview;
byId("compare").onclick = () => {
  resetPreview();
  byId("preview").showModal();
};
byId("close-preview").onclick = () => byId("preview").close();
function renderEvidence() {
  const evaluation = state.evaluation;
  if (window.demoRequest)
    byId("report-type").textContent = "Offline checks · sample data";
  byId("evaluation-model").textContent = evaluation?.model || "No saved run";
  byId("evaluation-summary").replaceChildren();
  if (evaluation) {
    const metrics = [
      [
        `${evaluation.route_matches} / ${evaluation.case_count}`,
        "Expected routes matched",
      ],
      ...(evaluation.mode === "demo"
        ? []
        : [
            [
              evaluation.validated_live_extractions,
              "Validated model extractions",
            ],
          ]),
      [evaluation.review_required_but_drafted, "Review cases given a draft"],
    ];
    if (evaluation.category_case_count) {
      metrics.push([
        `${evaluation.category_matches} / ${evaluation.category_case_count}`,
        "Labelled intents matched",
      ]);
    }
    if (typeof evaluation.unnecessary_escalations === "number")
      metrics.push([
        evaluation.unnecessary_escalations,
        "Unnecessary escalations",
      ]);
    for (const [number, label] of metrics) {
      const statistic = element("div");
      statistic.append(element("strong", number), element("small", label));
      byId("evaluation-summary").append(statistic);
    }
  }
  byId("evaluation-empty").hidden = Boolean(evaluation);
  byId("evaluation-rows").replaceChildren();
  for (const item of evaluation?.cases || []) {
    const row = element("tr");
    row.append(element("td", item.id));
    for (const [category, route] of [
      [item.expected_category, item.expected_route],
      [item.actual_category || item.extraction?.category, item.actual_route],
    ]) {
      const cell = element("td");
      cell.append(
        element(
          "strong",
          category ? category.replaceAll("_", " ") : "Intent not labelled",
        ),
        element("p", route.replaceAll("_", " ")),
      );
      row.append(cell);
    }
    const mismatch = !item.matched || item.category_matched === false;
    const result = element("td");
    result.append(
      badge(
        mismatch
          ? "Mismatch"
          : item.expected_category
            ? "Matched"
            : "Route matched",
        mismatch ? "amber" : "teal",
      ),
    );
    row.append(result);
    byId("evaluation-rows").append(row);
  }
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
function modeHint() {
  byId("mode-hint").textContent =
    byId("mode").value === "live"
      ? "One small paid model call per new ticket. Only message text goes to OpenAI."
      : "Phrase rules handle clear requests. For unfamiliar wording, a nearest-neighbour classifier compares the message with labelled examples.";
}
async function refresh() {
  state = await api("/api/state");
  byId("live-option").disabled = !state.live_available;
  if (window.demoRequest) byId("live-option").hidden = true;
  if (!state.live_available) byId("mode").value = "demo";
  modeHint();
  render();
}
function loadSample(ticketId) {
  const sample = state.samples.find((ticket) => ticket.ticket_id === ticketId);
  byId("ticket-id").value = `CASE-${Date.now()}`;
  byId("email").value = sample?.sender_email || "alex@example.com";
  byId("order-id").value =
    sample?.order_id || sample?.message.match(/\bORD-\d{4,8}\b/i)?.[0] || "";
  byId("message").value = sample?.message || "";
}
async function review(action) {
  const run = selectedCase();
  if (!run || reviewing) return;
  const note = byId("review-note").value;
  if (action !== "approve_draft" && !note.trim()) {
    feedback("Add a note describing the next step.", true);
    byId("review-note").focus();
    return;
  }
  const id = selectedId;
  const retry = action === "retry";
  const payload = {
    ticket_id: run.ticket_id,
    mode: run.mode,
    note,
    expected_revision: edits.get(id)?.revision ?? run.review?.revision ?? 0,
    expected_attempt: edits.get(id)?.attempt ?? run.attempt ?? 1,
  };
  if (retry) {
    const signature = JSON.stringify(payload);
    const previous = retryRequests.get(id);
    const eventId =
      previous?.signature === signature
        ? previous.eventId
        : crypto.randomUUID();
    retryRequests.set(id, { signature, eventId });
    payload.event_id = eventId;
  } else {
    Object.assign(payload, {
      event_id: crypto.randomUUID(),
      action,
      draft: byId("draft-text").value || null,
    });
  }
  reviewing = true;
  for (const control of document.querySelectorAll(
    ".review-actions button, #review-note, #draft-text",
  ))
    control.disabled = true;
  try {
    await api(retry ? "/api/reprocess" : "/api/review", payload);
    edits.delete(id);
    retryRequests.delete(id);
    await refresh();
    feedback(
      retry
        ? "Processing retried. Previous attempts and decisions are saved."
        : action === "approve_draft"
          ? "Draft approved and saved. No message sent."
          : "Operator decision saved.",
    );
  } catch (error) {
    if (error.status === 409) await refresh();
    feedback(
      error.message +
        (error.status === 409
          ? " Reset edits to load the latest saved version."
          : ""),
      true,
    );
  } finally {
    reviewing = false;
    for (const control of document.querySelectorAll(
      ".review-actions button, #review-note, #draft-text",
    ))
      control.disabled = false;
  }
}

for (const button of document.querySelectorAll("[data-view]"))
  button.addEventListener("click", () => setView(button.dataset.view));
for (const button of document.querySelectorAll("[data-status]"))
  button.addEventListener("click", () => setFilter(button.dataset.status));
byId("start").onclick = () => byId("load-scenarios").click();
byId("back").onclick = () => byId("queue-view").classList.remove("reading");
for (const id of ["sort", "issue"])
  byId(id).onchange = () => {
    selectedId = null;
    render();
    document.querySelector(".table-scroll").scrollTop = 0;
  };
document.addEventListener("keydown", (event) => {
  if (
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.defaultPrevented ||
    byId("queue-view").hidden ||
    byId("request-dialog").open ||
    byId("preview").open ||
    event.target.matches?.("input, textarea, select, [contenteditable]")
  )
    return;
  if (event.key === "/") {
    event.preventDefault();
    byId("back").click();
    byId("search").focus();
    return;
  }
  if (!["j", "k"].includes(event.key)) return;
  const visible = visibleCases();
  const run =
    visible[
      visible.findIndex((item) => caseKey(item) === selectedId) +
        (event.key === "j" ? 1 : -1)
    ];
  if (run) {
    selectCase(run);
    const row = document.querySelector("tr.selected");
    row.focus({ preventScroll: true });
    row.scrollIntoView?.({ block: "nearest" });
  }
});
byId("search").addEventListener("input", render);
byId("draft-text").addEventListener("input", captureEdits);
byId("review-note").addEventListener("input", captureEdits);
byId("reset-edits").addEventListener("click", () => {
  edits.delete(selectedId);
  renderDetail();
});
byId("refresh").addEventListener("click", () =>
  refresh()
    .then(() =>
      feedback("Queue refreshed. Any unsaved edits are kept in this session."),
    )
    .catch((error) => feedback(error.message, true)),
);
byId("approve-draft").addEventListener("click", () => review("approve_draft"));
byId("mark-reviewed").addEventListener("click", () => review("mark_reviewed"));
byId("hold-case").addEventListener("click", () => review("hold"));
byId("retry-processing").addEventListener("click", () => review("retry"));
byId("read-draft").onclick = () => {
  byId("draft-text").focus({ preventScroll: true });
  byId("draft-text").scrollIntoView({ block: "center", behavior: "smooth" });
};
byId("rewrite").onclick = () => {
  const run = selectedCase();
  byId("sample").value = "";
  byId("new-request").click();
  byId("order-id").value =
    run.ticket.order_id ||
    run.order?.order_id ||
    run.extraction?.order_id ||
    "";
  byId("email").value = run.ticket.sender_email;
  byId("message").value = run.ticket.message;
  byId("message").select();
};
for (const button of document.querySelectorAll("[data-text]"))
  button.onclick = () => {
    byId("sample").value = "";
    byId("message").value = button.dataset.text;
    byId("message").focus();
  };
byId("new-request").addEventListener("click", () => {
  loadSample(byId("sample").value);
  byId("request-feedback").textContent = "";
  byId("request-dialog").showModal();
  byId("message").select();
});
for (const id of ["close-dialog", "cancel-request"])
  byId(id).addEventListener("click", () => byId("request-dialog").close());
byId("message").oninput = () => {
  byId("sample").value = "";
};
byId("sample").addEventListener("change", () =>
  loadSample(byId("sample").value),
);
byId("mode").addEventListener("change", modeHint);
byId("ticket-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  byId("process").disabled = true;
  byId("request-feedback").textContent = "Processing request…";
  const ticket = {
    ticket_id: byId("ticket-id").value,
    sender_email: byId("email").value,
    message: byId("message").value,
  };
  if (byId("order-id").value.trim())
    ticket.order_id = byId("order-id").value.trim();
  try {
    const run = await api("/api/process", { mode: byId("mode").value, ticket });
    selectedId = caseKey(run);
    byId("search").value = "";
    await refresh();
    selectedId = caseKey(run);
    setFilter("all");
    selectCase(run);
    byId("request-dialog").close();
    feedback(
      run.replayed
        ? "Saved result returned. No repeat model call."
        : "Request processed. Check the decision and next step.",
    );
  } catch (error) {
    byId("request-feedback").textContent = error.message;
  } finally {
    byId("process").disabled = false;
  }
});
byId("load-scenarios").addEventListener("click", async () => {
  if (window.demoRequest) {
    if (
      window.confirm(
        "Reset the demo? Your new requests, notes and decisions will be cleared.",
      )
    )
      window.location.reload();
    return;
  }
  byId("start").disabled = byId("load-scenarios").disabled = true;
  try {
    const batch = await api("/api/demo", { mode: "demo" });
    await refresh();
    byId("search").value = "";
    setFilter("all");
    feedback(`${batch.results.length} sample requests loaded.`);
  } catch (error) {
    feedback(error.message, true);
  } finally {
    byId("start").disabled = byId("load-scenarios").disabled = false;
  }
});
refresh()
  .then(() => {
    state.samples.forEach((sample) => {
      const option = element(
        "option",
        `${sampleLabels[sample.ticket_id] || "Sample request"} · ${sample.ticket_id}`,
      );
      option.value = sample.ticket_id;
      byId("sample").append(option);
    });
    byId("sample").value = window.demoRequest ? "TRY-001" : "DEMO-001";
  })
  .catch((error) => feedback(error.message, true));
