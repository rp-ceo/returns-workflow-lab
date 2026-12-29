"use strict";

let activeReply = null;
const story = "TRY-004";

function eventKey(key, payload) {
  const signature = JSON.stringify(payload);
  const previous = retryRequests.get(key);
  if (previous?.signature === signature) return previous.eventId;
  const eventId = crypto.randomUUID();
  retryRequests.set(key, { eventId, signature });
  return eventId;
}
function renderConversation(run) {
  const turns = run.messages || [{ text: run.ticket.message }];
  const prior = byId("prior-messages");
  prior.hidden = turns.length < 2;
  prior.replaceChildren();
  for (const [index, turn] of turns.slice(0, -1).entries()) {
    const line = element("p");
    line.append(
      element("small", "Message " + (index + 1)),
      element("span", turn.text),
    );
    prior.append(line);
  }
  byId("original-message").textContent = turns.at(-1).text;
  byId("message-title").textContent =
    turns.length > 1
      ? "Latest reply · " + turns.length + " messages"
      : "Customer message";
  const guided = run.mode === "demo" && run.ticket_id === story;
  const hint = byId("next-example");
  const button = byId("try-followup");
  hint.hidden = !guided;
  if (!guided) return;
  let suggestion = "";
  let instruction = "";
  const status = statusOf(run);
  if (status === "resolved") {
    instruction = "";
  } else if (status === "reviewed" && issueOf(run) === "Damaged item") {
    instruction =
      "Check the simulated warehouse receipt to verify what happened to the shoes.";
  } else if (status === "needs_review" && issueOf(run) === "Damaged item") {
    instruction =
      "The original draft is blocked. Record the investigation below, then mark it reviewed.";
  } else if (status === "needs_review") {
    instruction = "Investigate the new issue before continuing.";
  } else if (run.route === "order_reference_request_draft") {
    instruction = "Alex has found the order number.";
    suggestion = "I found it. My order number is ORD-1001.";
    button.textContent = "Add order number →";
  } else if (run.route === "return_instructions_draft") {
    instruction = "The order checks passed. Alex notices a fault.";
    suggestion =
      "I just noticed the sole has split. Does that change anything?";
    button.textContent = "Report damage →";
  }
  byId("thread-hint").textContent = instruction;
  button.hidden = !suggestion;
  button.onclick = () => openReply(suggestion);
  hint.hidden = !instruction;
}

function renderActions(run) {
  const status = statusOf(run);
  const held = Boolean(run.draft) && status === "needs_review";
  const decided = ["approved", "reviewed", "resolved"].includes(status);
  byId("approve-draft").hidden = status !== "draft_ready" || !run.draft;
  byId("mark-reviewed").hidden = status !== "needs_review" || held;
  byId("release").hidden = !held;
  byId("hold-case").hidden = status !== "draft_ready";
  byId("reopen").hidden = !decided;
  byId("verify").hidden =
    status !== "reviewed" ||
    issueOf(run) !== "Damaged item" ||
    run.mode !== "demo";
  byId("retry-processing").hidden = !run.can_reprocess || decided;
  byId("draft-text").readOnly = decided || held;
  byId("draft-status").textContent = held
    ? "On hold"
    : decided
      ? "Saved version"
      : edits.get(selectedId)?.generated
        ? "AI draft · check before approval"
        : "Editable template";
  let hint = {
    draft_ready: "Saves your decision. Nothing is sent.",
    needs_review: held
      ? "The hold blocks approval and routing. Record why it can be released."
      : "Add a note with the next step for " + (run.owner || "the team") + ".",
    reviewed: "A decision is on file. Receipt and refund remain unconfirmed.",
    approved: "Approval recorded. Nothing has been sent.",
    resolved: "Reopen only if there’s a new issue.",
  }[status];
  if (run.can_reprocess && !decided)
    hint =
      "Record the reason before retrying." +
      (run.mode === "live" ? " A retry may use API credit." : "");
  byId("review-state-note").textContent = hint;
}
function openReply(suggestion = "") {
  const run = selectedCase();
  if (!run || reviewing) return;
  if (edits.has(selectedId)) {
    feedback("Save or reset your edits before adding a customer reply.", true);
    return;
  }
  activeReply = {
    mode: run.mode,
    ticket_id: run.ticket_id,
    expected_attempt: run.attempt || 1,
    expected_revision: run.review?.revision || 0,
  };
  byId("reply-context").textContent =
    run.ticket_id + " · " + run.ticket.sender_email;
  byId("reply-text").value = suggestion;
  byId("reply-feedback").textContent = "";
  byId("reply-effect").textContent =
    "New information triggers a fresh decision. Simple thanks go to the activity log." +
    (run.mode === "live"
      ? " A new check sends the conversation to the model and may use API credit."
      : "");
  byId("reply-dialog").showModal();
  byId("reply-text").focus();
}
async function submitReply(event) {
  event.preventDefault();
  const reply = byId("reply-text").value.trim();
  if (!reply || !activeReply) return;
  const body = { ...activeReply, message: reply };
  const key = caseKey(body);
  body.event_id = eventKey(key, body);
  byId("save-reply").disabled = true;
  byId("reply-feedback").textContent = "Checking the conversation…";
  try {
    const run = await api("/api/followup", body);
    retryRequests.delete(key);
    await showCase(run);
    byId("reply-dialog").close();
    feedback(
      run.acknowledged
        ? "Thanks recorded. The decision is unchanged."
        : "New message checked. Previous decisions are in the activity log.",
    );
  } catch (error) {
    if (error.status === 409) await refresh();
    byId("reply-feedback").textContent = error.message;
  } finally {
    byId("save-reply").disabled = false;
  }
}
function bindConversation() {
  byId("followup").onclick = () => openReply();
  byId("release").onclick = () => review("release");
  byId("reopen").onclick = () => review("reopen");
  byId("verify").onclick = () => review("verify_receipt");
  byId("close-reply").onclick = byId("cancel-reply").onclick = () =>
    byId("reply-dialog").close();
  byId("reply-form").onsubmit = submitReply;
  byId("start-thread").onclick = async () => {
    const ticket = state.samples.find((item) => item.ticket_id === story);
    if (!ticket) return;
    byId("start-thread").disabled = true;
    try {
      const run = await api("/api/process", { mode: "demo", ticket });
      await showCase(run);
    } catch (error) {
      feedback(error.message, true);
    } finally {
      byId("start-thread").disabled = false;
    }
  };
}
