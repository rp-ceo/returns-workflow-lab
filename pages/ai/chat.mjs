import { clearModel, generate, hasModel, loadModel } from "./model.mjs";
import { issueWith, prompt } from "./reply.mjs";

const input = byId("shopper-text");
const order = byId("ai-order");
const log = byId("chat-log");
const send = byId("chat-send");
const stop = byId("chat-stop");
const reset = byId("clear-chat");
const open = byId("chat-inbox");
const remove = byId("remove-model");
const status = byId("ai-status");
const info = byId("model-info");
const progress = byId("model-progress");
const note = byId("chat-progress");
const warning = byId("chat-error");
const conversation = [];
let current;
let model;
let task;
let transferring = false;
let cached = false;

function controls() {
  const busy = Boolean(task) || transferring;
  const typed = Boolean(input.value.trim());
  order.disabled = busy || conversation.length > 0;
  send.hidden = busy;
  stop.hidden = !task;
  stop.disabled = Boolean(task?.abort.signal.aborted);
  reset.hidden = !conversation.length;
  reset.disabled = busy;
  remove.hidden = !cached;
  remove.disabled = busy;
  open.disabled = busy;
  input.readOnly = transferring || Boolean(task?.message);
  for (const choice of byId("chat-examples").children)
    choice.disabled = input.readOnly;
  send.textContent = model
    ? "Send"
    : cached
      ? typed
        ? "Send"
        : "Start AI"
      : typed
        ? "Load & send"
        : "Load model";
  send.disabled = Boolean(model) && !typed;
  const fresh = !model && !cached;
  info.hidden = busy || Boolean(model);
  info.textContent = fresh
    ? "First load ≈ 745 MB. You can use the inbox while it downloads."
    : "The model is saved on this device.";
  status.textContent = model
    ? "Ready"
    : busy
      ? "Starting"
      : cached
        ? "Saved"
        : "On device";
  status.classList.toggle("ready", Boolean(model));
  if (!busy) note.hidden = progress.hidden = true;
}

function error(message) {
  warning.hidden = !message;
  warning.textContent = message;
}

function update(message, fraction) {
  const percent = Math.round(fraction * 100);
  const shown = Number.isFinite(percent);
  const label = shown ? message + " · " + percent + "%" : message + "…";
  if (!note.hidden && note.textContent === label) return;
  note.hidden = false;
  note.textContent = label;
  progress.hidden = !shown;
  if (shown) progress.value = fraction;
}

function bubble(role, label, text) {
  const row = element("div", undefined, "chat-turn " + role);
  row.append(element("small", label), element("p", text));
  byId("chat-empty").hidden = true;
  log.append(row);
  log.scrollTop = log.scrollHeight;
  return row;
}

function decision(result) {
  byId("decision-empty").hidden = Boolean(result);
  byId("chat-decision").hidden = !result;
  if (!result) return;
  const held = result.route === "human_review";
  const badge = byId("decision-state");
  badge.textContent = held ? "Needs review" : "Draft allowed";
  badge.className = held ? "pill amber" : "pill teal";
  byId("decision-issue").textContent = result.issue_name;
  const reason = result.checks.find((item) => !item.passed)?.detail;
  byId("decision-action").textContent = reason || result.reason;
  const facts = byId("decision-checks");
  facts.replaceChildren();
  const row = (label, value) => {
    const line = element("div");
    line.append(element("span", label), element("b", value));
    facts.append(line);
  };
  row("Owner", result.owner);
  if (result.order) row("Status", result.order.status.replace("_", " "));
  if (result.route === "tracking_update_draft")
    row("Tracking", result.order.tracking_reference);
  for (const check of result.checks) {
    if (["intent", "lookup", "reference", "delivery"].includes(check.code))
      continue;
    row(check.label, check.passed ? "Yes" : "No");
  }
  open.textContent =
    held || !result.preview
      ? "Move ticket to Inbox →"
      : "Review draft in Inbox →";
  byId("transfer-note").textContent = held
    ? "The AI reply is a preview. Only the ticket moves to review."
    : result.preview
      ? "Move this chat and edit the draft before approving it."
      : "The store’s standard template is available in the inbox.";
}

function ticketFor(message) {
  const text = [...conversation, message].join("\n");
  if (text.length > 4000)
    throw new Error(
      "This chat has reached the ticket limit. Start a new chat.",
    );
  const ticket = {
    ticket_id: "CHAT-" + crypto.randomUUID().slice(0, 8),
    sender_email: order.selectedOptions[0].dataset.sender,
    message: text,
  };
  if (order.value) ticket.order_id = order.value;
  return ticket;
}

async function reply(run, turns, signal) {
  let correction = "";
  const start = performance.now();
  for (let attempt = 0; attempt < 2; attempt++) {
    update(attempt ? "Checking a new draft" : "Writing on this device");
    const answer = await generate(
      model,
      prompt(run, turns, correction, current?.preview),
      signal,
      (n) => {
        if (n % 8 === 0)
          update((attempt ? "Rewriting" : "Writing") + " · " + n + " tokens");
      },
    );
    correction = issueWith(answer.text, run);
    if (!correction)
      return { text: answer.text, seconds: (performance.now() - start) / 1000 };
  }
  return null;
}

async function submit(event) {
  event.preventDefault();
  if (task || transferring) return;
  const message = input.value.trim();
  if (!message && model) return;
  const abort = new AbortController();
  task = { abort, message };
  controls();
  error("");
  let pending;
  try {
    let result;
    if (message) {
      const ticket = ticketFor(message);
      pending = bubble("shopper", "You · Shopper", message);
      input.value = "";
      update("Checking order and policy");
      result = await window.demoRequest("/api/check-ticket", {
        mode: "demo",
        ticket,
      });
      result.policy = state.policy;
      abort.signal.throwIfAborted();
      decision(result);
    }
    if (!model) {
      const engine = await loadModel(abort.signal, update);
      model = engine.model;
      cached = engine.cached;
      byId("cache-state").hidden = Boolean(cached);
      if (!cached)
        byId("cache-state").textContent =
          "The browser could not save the model. Reloading will require a new download.";
      controls();
    }
    if (!message) return;
    const answer = await reply(
      result,
      [...conversation, message],
      abort.signal,
    );
    abort.signal.throwIfAborted();
    if (answer) {
      result.preview = answer.text;
      const label = `AI draft · LFM2.5 · ${answer.seconds.toFixed(1)}s`;
      bubble("generated", label, answer.text);
    } else {
      bubble(
        "withheld",
        "Reply withheld",
        "The draft failed a wording check. Review the case before replying.",
      );
    }
    current = result;
    conversation.push(message);
    decision(current);
  } catch (reason) {
    pending?.remove();
    if (message) input.value = message;
    byId("chat-empty").hidden = Boolean(conversation.length);
    decision(current);
    if (!model) cached = await hasModel();
    if (!abort.signal.aborted)
      error(reason.message || "Could not run the model. Retry or open Inbox.");
  } finally {
    task = null;
    controls();
    if (!byId("live-view").hidden) input.focus({ preventScroll: true });
  }
}

async function moveTicket() {
  if (!current || task || transferring) return;
  const { ticket, preview } = current;
  transferring = true;
  controls();
  try {
    const result = await window.demoRequest("/api/process", {
      mode: "demo",
      ticket,
    });
    const useDraft =
      preview &&
      !result.replayed &&
      result.draft &&
      statusOf(result) === "draft_ready";
    if (useDraft) {
      edits.set(caseKey(result), {
        draft: preview,
        note: "",
        generated: true,
        attempt: result.attempt || 1,
        revision: result.review?.revision || 0,
      });
    }
    await showCase(result);
    clearChat();
    feedback(
      useDraft
        ? "Check the AI draft. Reset to restore the standard template."
        : "Moved the shopper’s messages to the inbox for review.",
    );
  } catch (reason) {
    error(reason.message);
  } finally {
    transferring = false;
    controls();
  }
}

input.oninput = controls;
input.onkeydown = (event) => {
  if (
    event.key === "Enter" &&
    !event.shiftKey &&
    !event.isComposing &&
    !task &&
    (model || cached) &&
    input.value.trim()
  ) {
    event.preventDefault();
    byId("chat-form").requestSubmit();
  }
};
const suggestions = [
  "Can I return these green boots? They’re a size too big.",
  "I want to return my jacket. My card was also charged twice.",
  "Quiero devolver una chaqueta. Llegó con la cremallera rota.",
];
[...byId("chat-examples").children].forEach((button, index) => {
  button.onclick = () => {
    input.value = suggestions[index];
    input.focus();
    controls();
  };
});
byId("chat-form").onsubmit = submit;
open.onclick = moveTicket;
stop.onclick = () => {
  stop.disabled = true;
  update("Stopping");
  task?.abort.abort();
};
function clearChat() {
  current = null;
  conversation.length = 0;
  input.value = "";
  log.querySelectorAll(".chat-turn").forEach((e) => e.remove());
  byId("chat-empty").hidden = false;
  decision(null);
  error("");
  controls();
  if (!byId("live-view").hidden) input.focus();
}
reset.onclick = clearChat;
remove.onclick = async () => {
  remove.disabled = true;
  const report = byId("cache-state");
  report.hidden = false;
  try {
    await clearModel();
    cached = await hasModel();
    report.textContent = cached
      ? "Could not remove the saved model."
      : "Saved model removed. Refresh to clear memory.";
  } catch {
    report.textContent =
      "Could not remove the saved model. Clear this site’s data in your browser.";
  } finally {
    controls();
  }
};
function deepLink() {
  if (location.hash === "#live") setView("live");
}
window.addEventListener("hashchange", deepLink);
deepLink();
hasModel().then((found) => {
  if (!model && !task) cached = found;
  controls();
});
