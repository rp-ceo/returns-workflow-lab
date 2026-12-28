"use strict";

function setTabs(next) {
  filter = next;
  byId("issue").value = "";
  document
    .querySelectorAll(".tabs button")
    .forEach((button) =>
      button.classList.toggle("active", button.dataset.status === next),
    );
  setView("queue");
}
function setFilter(next) {
  setTabs(next);
  loadPage();
}
function issueOf(run) {
  if (run.issue_name) return run.issue_name;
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
  if (paged()) return state.runs;
  const clean = (text) =>
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replaceAll("’", "'")
      .toLowerCase();
  const query = clean(byId("search").value).trim();
  return state.runs
    .filter((run) => {
      if (byId("issue").value && issueOf(run) !== byId("issue").value)
        return false;
      const status = statusOf(run);
      const matchesStatus =
        filter === "all" ||
        (filter === "done"
          ? ["approved", "reviewed", "resolved"].includes(status)
          : filter === status);
      const text = [
        run.ticket_id,
        run.ticket.message,
        run.ticket.order_id,
        run.owner,
        issueOf(run),
        run.reason,
        run.review?.note,
        run.ticket.sender_email,
        run.order?.order_id,
        run.extraction?.order_id,
      ]
        .join(" ")
        .toLowerCase();
      return matchesStatus && (!query || clean(text).includes(query));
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
            resolved: 2,
          };
          const urgency = (run) =>
            statusOf(run) === "needs_review" &&
            issueOf(run) === "Product safety"
              ? -1
              : rank[statusOf(run)];
          return urgency(a) - urgency(b) || age;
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
  const counts =
    state.page?.counts ||
    runs.reduce((map, run) => {
      const status = statusOf(run);
      map[status] = (map[status] || 0) + 1;
      return map;
    }, {});
  const total = state.page?.total ?? runs.length;
  byId("nav-count").textContent = total;
  byId("review-count").textContent = counts.needs_review || 0;
  byId("draft-count").textContent = counts.draft_ready || 0;
  byId("done-count").textContent =
    (counts.approved || 0) + (counts.reviewed || 0) + (counts.resolved || 0);
  const issue = byId("issue");
  const current = issue.value;
  const issues = state.page?.issues || [...new Set(runs.map(issueOf))].sort();
  issue.replaceChildren(
    new Option("All issues", ""),
    ...issues.map((label) => new Option(label, label)),
  );
  issue.value = issues.includes(current) ? current : "";
  byId("empty-title").textContent = total
    ? "No matching requests"
    : "Review your first return";
  byId("empty-tip").textContent = total
    ? "Change the search or filters."
    : "Try fictional orders, from tracking questions to damaged goods. No messages or refunds are sent.";
  byId("start").hidden = !!total;

  const visible = visibleCases();
  if (!visible.some((run) => caseKey(run) === selectedId))
    selectedId = visible.length ? caseKey(visible[0]) : null;
  const {
    size = 25,
    offset = 0,
    matched = visible.length,
  } = paged() ? state.page : {};
  byId("queue-size").textContent =
    matched > size
      ? offset + 1 + "–" + (offset + visible.length) + " of " + matched
      : visible.length + " of " + total;
  byId("pager").hidden = matched <= size;
  byId("shortcuts").hidden = matched > size;
  byId("page-number").textContent =
    Math.floor(offset / size) + 1 + " / " + Math.ceil(matched / size);
  byId("previous").disabled = offset === 0;
  byId("next").disabled = offset + size >= matched;
  byId("queue-empty").hidden = visible.length > 0 || !total;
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
    request.append(
      element(
        "span",
        run.messages?.at(-1)?.text || run.ticket.message,
        "request-preview",
      ),
    );
    const metadata = element("div", undefined, "request-meta");
    const order =
      run.order?.order_id || run.extraction?.order_id || run.ticket.order_id;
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

let pageRequest = 0;
let previewRequest = 0;
function paged() {
  return state.page?.total > state.page?.size;
}
async function loadPage(offset = 0, focus = null) {
  const request = ++pageRequest;
  try {
    if (paged()) {
      const result = await api("/api/queue", {
        search: byId("search").value,
        status: filter,
        issue: byId("issue").value,
        sort: byId("sort").value,
        offset,
        focus: focus || "",
      });
      if (request !== pageRequest) return;
      Object.assign(state, result);
    }
    render();
    document.querySelector(".table-scroll").scrollTop = 0;
    if (focus)
      document
        .querySelector("tr.selected")
        ?.scrollIntoView?.({ block: "nearest" });
  } catch (error) {
    if (request === pageRequest) feedback(error.message, true);
  }
}
async function showCase(run) {
  const key = caseKey(run);
  byId("search").value = "";
  byId("sort").value = "recent";
  setTabs("all");
  selectedId = key;
  await refresh();
  if (selectedId !== key || !selectedCase())
    throw new Error(
      "Request saved. Refresh the inbox to view the latest decision.",
    );
  if (run.replayed) {
    const latest = await api("/api/case", {
      mode: run.mode,
      ticket_id: run.ticket_id,
    });
    if (selectedId !== key) return;
    const index = state.runs.findIndex((item) => caseKey(item) === key);
    if (index >= 0) state.runs[index] = latest;
  }
  selectCase(selectedCase());
  document.querySelector("tr.selected")?.scrollIntoView?.({ block: "nearest" });
}
function pagePreview(limit) {
  const items = state.runs.filter(
    (run) =>
      Number.isFinite(run.order?.total_eur) && run.checks.some(valueCheck),
  );
  const orders = new Set(
    items.map((item) => item.order.order_id || caseKey(item)),
  );
  const affected = new Map();
  const examples = [];
  let before = 0,
    after = 0;
  for (const item of items) {
    const wasReview = item.route === "human_review";
    const review = item.checks.some((check) =>
      valueCheck(check) ? item.order.total_eur > limit : !check.passed,
    );
    before += Number(wasReview);
    after += Number(review);
    if (review !== wasReview) {
      examples.push({
        key: caseKey(item),
        amount: item.order.total_eur,
        review,
      });
      affected.set(item.order.order_id || caseKey(item), item.order);
    }
  }
  const values = [...affected.values()];
  return {
    assessed: items.length,
    before,
    after,
    changed: examples.length,
    examples,
    orders: orders.size,
    affected: affected.size,
    value:
      values.reduce((sum, o) => sum + Math.round(o.total_eur * 100), 0) / 100,
    markets: [...new Set(values.map((o) => o.country).filter(Boolean))].sort(),
  };
}
function valueCheck(check) {
  return check.code
    ? check.code === "value"
    : check.label === "Within value threshold";
}
async function previewPolicy() {
  const seq = ++previewRequest;
  const input = byId("limit");
  const rows = byId("changes");
  const impact = byId("impact");
  const exposure = byId("exposure");
  exposure.textContent = "";
  impact.textContent = "Checking the full inbox…";
  rows.replaceChildren();
  byId("scope").textContent = "";
  if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) {
    impact.textContent =
      "Enter a non-negative euro amount with up to two decimals.";
    return;
  }
  try {
    const limit = input.valueAsNumber;
    const result = paged()
      ? await api("/api/preview", { limit })
      : pagePreview(limit);
    if (seq !== previewRequest) return;
    const { assessed, before, after, changed, examples } = result;
    if (!assessed) {
      impact.textContent = "No qualifying return checks yet.";
      return;
    }
    byId("scope").textContent =
      assessed +
      " return checks across the full inbox · " +
      result.orders +
      " distinct orders. Current threshold " +
      money(state.policy.manual_review_above_eur) +
      ". Operator decisions are excluded.";
    impact.textContent = "Manual reviews: " + before + " → " + after;
    if (changed) {
      const count = result.affected;
      exposure.textContent =
        changed +
        " " +
        (changed === 1 ? "request changes" : "requests change") +
        " route across " +
        count +
        " " +
        (count === 1 ? "order" : "orders") +
        " (" +
        result.markets.join(", ") +
        "). Total order value " +
        money(result.value) +
        ". No refund is issued.";
    }
    for (const item of examples) {
      const [mode, ...parts] = item.key.split(":");
      const ticket_id = parts.join(":");
      const row = element("button", undefined, "change");
      row.append(
        element("span", ticket_id + " · " + money(item.amount)),
        badge(
          item.review ? "To review" : "To draft",
          item.review ? "amber" : "teal",
        ),
      );
      row.onclick = async () => {
        byId("preview").close();
        try {
          await showCase({ mode, ticket_id, replayed: true });
        } catch (error) {
          feedback(error.message, true);
        }
      };
      rows.append(row);
    }
    if (!changed) rows.append(element("p", "No requests would change route."));
    if (changed > examples.length)
      rows.append(
        element(
          "p",
          "Showing " + examples.length + " of " + changed + " changes.",
        ),
      );
  } catch (error) {
    if (seq === previewRequest) impact.textContent = error.message;
  }
}
