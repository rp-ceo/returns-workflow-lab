import { acknowledgement } from "../case/decision.mjs";
import { startCase } from "../case/main.mjs";
import { checker } from "./check.mjs";
import { browserDraft } from "./browser.mjs";
import { hostedDraft } from "./hosted.mjs";
import { decoder } from "./decoder.mjs";
import { writeDraft } from "./compose.mjs";
import { issueWith, prompt } from "./reply.mjs";

const catalog = JSON.parse(byId("chat-catalog").textContent);
const checkTicket = checker(catalog);
let chatTrace;
const gateway =
  !window.offlineDesk && location.protocol === "https:"
    ? byId("live-view").dataset.drafts
    : null;
const ask = hostedDraft(gateway);
const online = byId("use-hosted");
if (gateway) byId("hosted-option").hidden = false;
let compact;
async function prepare() {
  const read = window.offlineDesk?.read || fetch;
  const pending = window.chatDownload;
  window.chatDownload = null;
  const response = (await pending) || (await read("./ai/returns.bin"));
  if (!response.ok)
    throw new Error("Could not load the draft model. Retry to reconnect.");
  return decoder(await response.arrayBuffer());
}

function warm() {
  if (!compact) {
    compact = prepare();
    compact.catch(() => {
      compact = null;
    });
  }
  return compact;
}
const input = byId("shopper-text");
const order = byId("ai-order");
const log = byId("chat-log");
const send = byId("chat-send");
const stop = byId("chat-stop");
const reset = byId("clear-chat");
const open = byId("chat-inbox");
const remove = byId("remove-model");
const status = byId("ai-status");
const large = byId("load-large");
const progress = byId("model-progress");
const note = byId("chat-progress");
const warning = byId("chat-error");
const conversation = [];
const received = [];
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
  if (transferring) open.textContent = "Checking in Inbox…";
  input.readOnly = transferring || Boolean(task?.message);
  for (const choice of byId("chat-examples").children)
    choice.disabled = input.readOnly;
  send.disabled = !typed || busy;
  large.disabled = busy || Boolean(gateway && online.checked);
  large.textContent = model
    ? "Use the compact model"
    : cached
      ? "Start saved LFM2.5"
      : "Load LFM2.5 · 745 MB";
  online.disabled = busy || Boolean(model) || conversation.length > 0;
  const remote = gateway && online.checked && !model;
  byId("engine-name").textContent = model
    ? "LFM2.5 · 1.2B"
    : remote
      ? "GPT-5.4 mini + local fallback"
      : "Local AI";
  byId("chat-privacy").textContent = remote
    ? "Fictional orders only. Messages may go to OpenAI for drafting."
    : "Fictional orders only. Your messages stay in this tab.";
  status.textContent = transferring
    ? "Opening inbox"
    : task
      ? "Working"
      : "Ready";
  status.classList.toggle("ready", !busy);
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
  if (received.length >= 41)
    throw new Error("Start a new chat after 40 replies.");
  if ([...received, message].join("\n").length > 4000)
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
  const decode = await warm();
  signal.throwIfAborted();
  const text = writeDraft(decode, run, turns);
  if (!model) {
    if (gateway && online.checked) {
      const draft = await ask(run, turns, signal);
      signal.throwIfAborted();
      if (draft) return { text: draft, name: "GPT-5.4 mini" };
      return text ? { text, name: "Returns model · local fallback" } : null;
    }
    const native = await browserDraft(run, turns, signal);
    if (native) return { text: native, name: "Browser AI" };
    return text ? { text, name: "Returns model" } : null;
  }
  const { generate } = await import("./model.mjs");
  let correction = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    update(attempt ? "Checking a new draft" : "Writing on this device");
    const answer = await generate(
      model,
      prompt(run, turns, correction),
      signal,
      (n) => {
        if (n % 8 === 0)
          update((attempt ? "Rewriting" : "Writing") + " · " + n + " tokens");
      },
    );
    correction = issueWith(answer.text, run, turns.at(-1));
    if (!correction) return { text: answer.text, name: "LFM2.5" };
  }
  return text ? { text, name: "Returns model" } : null;
}

async function submit(event) {
  event.preventDefault();
  if (task || transferring) return;
  const message = input.value.trim();
  if (!message) return;
  const abort = new AbortController();
  task = { abort, message };
  controls();
  error("");
  let pending;
  try {
    const ticket = ticketFor(message);
    pending = bubble("shopper", "You · Shopper", message);
    input.value = "";
    if (current && acknowledgement(catalog, message)) {
      received.push(message);
      chatTrace = { ...chatTrace, ack: true, reply: message };
      const response =
        current.extraction.language === "es" ? "¡De nada!" : "You're welcome!";
      bubble("generated", "Acknowledgement · No decision change", response);
      return;
    }
    const result = checkTicket(ticket);
    decision(result);
    update("Writing a reply");
    const answer = await reply(
      result,
      [...conversation, message],
      abort.signal,
    );
    abort.signal.throwIfAborted();
    if (answer) {
      result.preview = answer.text;
      const label = "AI draft · " + answer.name;
      bubble("generated", label, answer.text);
    } else {
      bubble(
        "withheld",
        "Reply withheld",
        "The draft failed a wording check. Review the case before replying.",
      );
    }
    chatTrace = {
      run: result,
      start: current,
      version: conversation.length + 1,
      turns: [...conversation, message],
      preview: result.preview,
      writer: answer?.name,
      firstPreview: current?.preview,
      firstWriter: chatTrace?.writer,
    };
    current = result;
    conversation.push(message);
    received.push(message);
    decision(current);
  } catch (reason) {
    pending?.remove();
    if (message) input.value = message;
    byId("chat-empty").hidden = Boolean(conversation.length);
    decision(current);
    if (!abort.signal.aborted)
      error(reason.message || "Could not run the model. Retry or open Inbox.");
  } finally {
    task = null;
    controls();
    if (!byId("live-view").hidden) input.focus({ preventScroll: true });
  }
}

window.addEventListener("inbox-loading", (event) => {
  if (transferring) byId("transfer-note").textContent = event.detail;
});

async function moveTicket() {
  if (!current || task || transferring) return;
  const { ticket, preview } = current;
  transferring = true;
  error("");
  controls();
  byId("transfer-note").textContent = "Opening the workspace on this device…";
  update("Opening the inbox and checking the ticket again");
  try {
    const result = await window.demoRequest("/api/import-chat", {
      mode: "demo",
      ticket: { ...ticket, message: received[0] },
      replies: received.slice(1),
    });
    const useDraft =
      preview &&
      current.route === result.route &&
      current.issue_name === result.issue_name &&
      current.owner === result.owner &&
      current.order?.order_id === result.order?.order_id &&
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
    decision(current);
    controls();
  }
}

online.onchange = controls;
input.oninput = controls;
input.onkeydown = (event) => {
  if (
    event.key === "Enter" &&
    !event.shiftKey &&
    !event.isComposing &&
    !task &&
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
  chatTrace = null;
  current = null;
  online.checked = false;
  conversation.length = 0;
  received.length = 0;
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
    const { clearModel, hasModel } = await import("./model.mjs");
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
large.onclick = async () => {
  if (task || transferring || window.offlineDesk) return;
  const abort = new AbortController();
  task = { abort };
  controls();
  error("");
  try {
    if (model) {
      const previous = model;
      model = null;
      await previous.exit();
      return;
    }
    update("Starting LFM2.5");
    const { loadModel } = await import("./model.mjs");
    abort.signal.throwIfAborted();
    const engine = await loadModel(abort.signal, update);
    model = engine.model;
    cached = engine.cached;
    byId("cache-state").hidden = Boolean(cached);
    if (!cached)
      byId("cache-state").textContent =
        "Your browser could not save the optional model.";
  } catch (reason) {
    if (!abort.signal.aborted)
      error(reason.message + " The compact model is available.");
  } finally {
    task = null;
    controls();
  }
};
if (!window.offlineDesk) {
  byId("large-options").hidden = false;
  byId("large-options").parentElement.addEventListener(
    "toggle",
    async (event) => {
      if (!event.target.open || task) return;
      try {
        const { hasModel } = await import("./model.mjs");
        cached = await hasModel();
        controls();
      } catch {
        large.disabled = true;
      }
    },
  );
}
new ResizeObserver(() => {
  if (conversation.length || task) log.scrollTop = log.scrollHeight;
}).observe(log);
if (!byId("live-view").hidden) warm();
byId("try-ai").addEventListener("click", warm);
if (byId("case-study")) {
  const demo = startCase({ catalog, check: checkTicket, warm });
  byId("chat-trace").onclick = () => demo.setChat(chatTrace);
}
controls();
