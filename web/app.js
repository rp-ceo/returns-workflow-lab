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
  resolved: "Received",
};
const routeLabel = {
  return_instructions_draft: "Return request",
  tracking_update_draft: "Delivery question",
  order_reference_request_draft: "Missing order reference",
  human_review: "Exception review",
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
      : run.match || run.concern_matches?.length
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
  for (const section of document.querySelectorAll(
    'main > section[id$="-view"]',
  ))
    section.hidden = section.id !== `${next}-view`;
  byId("new-request").hidden = next === "live";
  if (window.workspaceView) window.workspaceView(next);
  else if (
    byId("live-view") &&
    (next === "queue" || next === "live" || location.hash === "#live")
  )
    history.replaceState(null, "", next === "live" ? "#live" : "#inbox");
  document
    .querySelectorAll(".nav-item")
    .forEach((button) =>
      button.classList.toggle("active", button.dataset.view === next),
    );
  byId("compare").hidden = next !== "queue";
  if (window.demoRequest) byId("session-status").hidden = next !== "queue";
  byId("start-thread").hidden = next !== "queue";
  if (next === "checks") loadReports();
  if (next === "pilot") updateEstimate();
  const labels = {
    live: [
      "Live AI",
      "Returns assistant",
      "Write as a shopper. See how each new detail changes the reply and the store’s decision.",
    ],
    pilot: [
      "Pilot",
      "Operations pilot",
      "Estimate the value of draft assistance before connecting a helpdesk.",
    ],
    queue: ["Returns", "Returns inbox", ""],
    workflow: [
      "Workflow",
      "How requests are routed",
      "Follow the hand-off from customer message to operator decision.",
    ],
    checks: [
      "Verification",
      "Workflow verification",
      "Synthetic messages. The Qwen comparison uses saved predictions from a local run.",
    ],
  };
  ["page-title", "page-subtitle"].forEach((id, index) => {
    byId(id).textContent = labels[next][index + 1];
  });
}
function nextStep(run) {
  if (statusOf(run) === "resolved") return "Return received at the warehouse";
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
    value: "Review the order value",
    identity: "Verify the customer's identity",
    window: "Review return eligibility",
    lookup: "Confirm the order reference",
    delivery: "Check delivery before proceeding",
    country: "Check the available return route",
    reference: "Confirm which order to handle",
  };
  if (run.processing_error) return "Check the service before retrying";
  if (run.issue) return (run.owner || "Support") + " · " + run.issue;
  if (run.extraction?.category === "damaged_item")
    return "Check the damage and request a photo";
  if (run.extraction?.category === "payment_problem")
    return "Verify the charge with payments";
  return labels[failed?.code] || "Review the request before replying";
}
function renderDetail() {
  const run = selectedCase();
  byId("no-selection").hidden = Boolean(run);
  byId("case-detail").hidden = !run;
  if (!run) return;
  const caseVersion = selectedId + "/" + run.attempt;
  const changedCase = byId("case-detail").dataset.caseKey !== caseVersion;
  byId("case-detail").dataset.caseKey = caseVersion;
  const status = statusOf(run);
  const progress = byId("case-progress");
  progress.replaceChildren();
  const checked = status === "reviewed" || status === "resolved";
  const investigation = checked
    ? "Reviewed"
    : status === "needs_review"
      ? run.draft
        ? "On hold"
        : "Open"
      : "Not needed";
  const receipt = run.review?.receipt;
  for (const [name, value] of [
    [
      "Next owner",
      status === "resolved" ? "Warehouse" : run.owner || "Customer support",
    ],
    ["Investigation", investigation],
    [
      "Return receipt",
      receipt ? "Verified · " + receipt.receipt_id : "Not confirmed",
    ],
  ]) {
    const item = element("div");
    item.append(element("small", name), element("b", value));
    progress.append(item);
  }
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
      : ["reviewed", "resolved"].includes(status) ||
          (status === "needs_review" && run.draft)
        ? savedNote(run)
        : failed?.detail || run.reason;
  renderConversation(run);
  const evidence = byId("intent-evidence");
  evidence.replaceChildren();
  evidence.classList.toggle(
    "learned",
    Boolean(run.match || run.concern_matches?.length),
  );
  const categoryNames = {
    return_request: "Return request",
    delivery_status: "Delivery question",
    payment_problem: "Payment issue",
    damaged_item: "Damaged item",
    other: "Unclear intent",
  };
  const category = categoryNames[run.extraction?.category];
  if (run.flags?.length && run.requests?.length)
    evidence.append(
      element(
        "span",
        "Requested · " +
          run.requests.map((item) => categoryNames[item]).join(" + "),
      ),
    );
  if (run.flags?.length) {
    for (const flag of run.flags) {
      evidence.append(element("strong", flag.issue + " · " + flag.team));
      if (flag.evidence) evidence.append(element("span", flag.evidence));
    }
    for (const match of run.concern_matches || [])
      evidence.append(
        element("span", "Similar report · “" + match.example + "”"),
      );
    if (run.match)
      evidence.append(
        element("span", "Nearest example · " + run.match.example),
      );
  } else if (run.match) {
    evidence.append(
      element("strong", "Text classifier → " + category),
      element("span", "Closest example · “" + run.match.example + "”"),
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
  byId("checks").parentElement.hidden = !run.checks.length;
  byId("check-summary").textContent =
    `${run.checks.filter((check) => check.passed).length} / ${run.checks.length} passed`;
  byId("response-section").hidden = !run.draft;
  byId("read-draft").hidden = !run.draft;
  const pending = edits.get(selectedId);
  byId("draft-text").value = pending?.draft ?? savedDraft(run);
  byId("review-note").value = pending?.note ?? savedNote(run);
  renderActions(run);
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
            : event.kind === "ack"
              ? "Customer acknowledgement"
              : event.kind === "followup"
                ? "Customer replied · attempt " + event.attempt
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
      requested: run.requests,
      related_examples: run.concern_matches,
      flags: run.flags,
      current_destination: run.destination,
      warehouse_receipt: run.review?.receipt,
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
      generated: edits.get(selectedId)?.generated,
      revision: edits.get(selectedId)?.revision ?? run.review?.revision ?? 0,
      attempt: edits.get(selectedId)?.attempt ?? run.attempt ?? 1,
    });
  updateEditLabel();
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
function modeHint() {
  byId("mode-hint").textContent =
    byId("mode").value === "live"
      ? "One small paid model call per new ticket. Only message text goes to OpenAI."
      : "Phrase rules handle clear requests. For unfamiliar wording, a nearest-neighbour classifier compares the message with labelled examples.";
}
async function refresh() {
  const request = ++pageRequest;
  const fresh = await api("/api/state");
  if (request !== pageRequest) return;
  state = fresh;
  byId("live-option").disabled = !state.live_available;
  if (window.demoRequest) byId("live-option").hidden = true;
  if (!state.live_available) byId("mode").value = "demo";
  modeHint();
  if (paged()) await loadPage(0, selectedId);
  else render();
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
  if (!["approve_draft", "verify_receipt"].includes(action) && !note.trim()) {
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
  if (!retry)
    Object.assign(payload, {
      action,
      draft: run.draft ? byId("draft-text").value || null : null,
    });
  payload.event_id = eventKey(id, payload);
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
    loadPage();
    document.querySelector(".table-scroll").scrollTop = 0;
  };
document.addEventListener("keydown", (event) => {
  if (
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.defaultPrevented ||
    byId("queue-view").hidden ||
    (window.workspaceView &&
      document.documentElement.dataset.chapter !== "inbox") ||
    byId("reply-dialog").open ||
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
byId("search").addEventListener("input", () => loadPage());
byId("previous").onclick = () => loadPage(state.page.offset - state.page.size);
byId("next").onclick = () => loadPage(state.page.offset + state.page.size);
bindConversation();
bindReports();
bindPilot();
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
  const reference = byId("order-id").value.trim();
  const sample = state.samples.find(
    (item) => item.ticket_id === byId("sample").value,
  );
  const inferred =
    sample &&
    !sample.order_id &&
    sample.message === ticket.message &&
    sample.message.match(/\bORD-\d{4,8}\b/i)?.[0] === reference;
  if (reference && !inferred) ticket.order_id = reference;
  try {
    const run = await api("/api/process", { mode: byId("mode").value, ticket });
    await showCase(run);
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
if (
  byId("live-view") &&
  (!location.hash ||
    location.hash === "#live" ||
    location.hash === "#playground")
) {
  setView("live");
  document.documentElement.classList.remove("chat-first");
}
refresh()
  .then(() => {
    state.samples.forEach((sample) => {
      const option = element(
        "option",
        `${sample.label || "Sample request"} · ${sample.ticket_id}`,
      );
      option.value = sample.ticket_id;
      byId("sample").append(option);
    });
    byId("sample").value = window.demoRequest ? "TRY-001" : "DEMO-001";
  })
  .catch((error) => feedback(error.message, true));
