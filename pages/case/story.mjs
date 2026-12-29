import { $, action, escape as html, icon, label, title } from "./ui.mjs";
import {
  evaluate,
  prompts,
  choices,
  destination,
  explain,
  previousState,
  renderTrace,
  trace,
} from "./decision.mjs";
import { writeDraft } from "../ai/compose.mjs";

const turns = $("turn-options");
const input = $("turn-input");

export function story({ catalog, check, warm }) {
  let language = "en",
    index = 0,
    run,
    userTrace,
    locked = false,
    decode;
  function begin() {
    warm()
      .then((model) => {
        decode = model;
        draft();
        if (location.hash === "#trace") renderLog();
      })
      .catch(() => {});
  }
  function draft() {
    if (!decode || !run || run.preview) return;
    run.firstPreview = writeDraft(decode, run.start, [run.turns[0]]);
    if (run.run.route !== "human_review") {
      run.preview =
        run.version === 1
          ? run.firstPreview
          : writeDraft(decode, run.run, run.turns);
      run.writer = "On-device GRU · checked preview";
    }
  }
  function reset(nextLanguage = language) {
    language = nextLanguage;
    $("initial-copy").textContent = "“" + prompts[language][0] + "”";
    $("initial-copy").lang = language;
    input.value = "";
    input.lang = language;
    input.placeholder =
      language === "es"
        ? "O escribe tu propio mensaje…"
        : "Or write your own follow-up…";
    $("turn-lang")
      .querySelectorAll("button")
      .forEach((b) =>
        b.setAttribute("aria-pressed", b.dataset.lang === language),
      );
    turns.innerHTML = choices
      .map(
        ([name, symbol], i) =>
          `<button type="button" data-reply="${i + 1}" aria-pressed="false"><span>${icon(symbol)}${name}</span><small lang="${language}">${html(prompts[language][i + 1])}</small></button>`,
      )
      .join("");
    select(0);
  }
  function select(next, custom = "") {
    index = next;
    const reply =
      next === -1 ? custom : next === 0 ? "" : prompts[language][next];
    run = evaluate(check, catalog, language, reply);
    draft();
    userTrace = false;
    if (next !== -1) input.value = "";
    turns
      .querySelectorAll("button")
      .forEach((b) =>
        b.setAttribute("aria-pressed", Number(b.dataset.reply) === index),
      );
    const stopped = run.run.route === "human_review";
    const old = run.version === 2;
    $("initial-tag").innerHTML =
      `${icon(old ? "lock" : "check")} <span class="version">V1</span> ${old ? "<s>Return draft ready</s>" : "Return draft ready for approval"}`;
    $("initial-tag").classList.toggle("past", old);
    const line = run.ack
      ? "An acknowledgement leaves the current draft unchanged."
      : explain(run.run);
    const badge = old
      ? "V2 · " + (stopped ? "Investigation" : "Draft for approval")
      : "V1 · Draft for approval";
    const panel = $("turn-result");
    panel.classList.toggle("review", stopped);
    panel.innerHTML = `<div class="outcome">
   <div class="out-label"><span>${icon(stopped ? "branch" : "check")}${badge}</span><span>${html(previousState(run))}</span></div>
   <h2>${html(destination(run.run))}</h2><p>${html(line)}</p>
   <div class="action-row"><a class="trace-link" href="#trace">See decision trace ${icon("arrow")}</a>
   <button class="to-case" data-commit>${stopped ? "Open investigation" : "Review draft"} ${icon("external")}</button></div>
   </div>`;
    if (
      next !== 0 &&
      panel.getBoundingClientRect().bottom > window.innerHeight &&
      $("st-intro").hidden === false
    )
      panel.scrollIntoView({
        block: "nearest",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
  }
  function renderLog(free = null) {
    if (free) userTrace = free;
    const context = userTrace || run;
    const { run: current, version, start, turns: messages, preview } = context;
    const stopped = current.route === "human_review";
    const old =
      version > 1 && start
        ? trace(start, {
            turns: messages.slice(0, -1),
            preview: context.firstPreview,
            writer: context.firstWriter || "On-device GRU · checked preview",
          })
        : null;
    const existing = $("st-log");
    const opened = existing
      ? new Set(
          [...existing.querySelectorAll("details[open]")].map((d) =>
            Number(d.dataset.point),
          ),
        )
      : new Set([stopped ? 3 : 6]);
    const active = $("st-content").contains(document.activeElement)
      ? document.activeElement.closest("[data-point]")?.dataset.point
      : null;
    $("st-content").innerHTML =
      title(
        "Decision trace · " + (userTrace ? "Free chat" : "Order #1001"),
        "Follow the decision.",
        "Inspect the signals and checks behind each step. A skipped check did not run.",
      ) +
      `
    <div class="trace-grid"><div class="trace-box"><div class="trace-top"><span class="kicker">Decision V${version}</span><button id="expand-log">Open all</button></div>
    <div id="st-log">${renderTrace(trace(current, context), old, opened)}</div></div>
    <aside class="trace-aside">
    <div class="st-ink"><div class="kicker">${html(current.owner)} · V${version}</div>
    <h2>${html(destination(current))}</h2><p>${html(explain(current))}</p>
    ${old ? `<div class="prev-line">V${version - 1} · ${html(destination(start))} · archived</div>` : ""}
    ${!stopped && preview ? `<blockquote>${html(preview)}</blockquote>` : ""}
    ${userTrace ? action("playground", "Return to chat", "st-button lime") : `<button class="st-button lime" data-commit>${stopped ? "Open investigation" : "Review draft"} ${icon("external")}</button>`}
    </div>
    ${
      userTrace
        ? `<p class="note-text">This view follows the last free chat. A suggested acknowledgement on a held case cannot be approved.</p>`
        : `<div class="trace-switch"><span class="kicker">Change the follow-up</span>
    ${prompts[language]
      .slice(1)
      .map(
        (s, i) =>
          `<button data-trace-choice="${i + 1}" aria-pressed="${index === i + 1}" lang="${language}">${html(s)}</button>`,
      )
      .join("")}
    ${action("live", "Write another message")}</div>`
    }
    </aside></div>`;
    if (active)
      $("st-log")
        .querySelector('[data-point="' + active + '"] summary')
        .focus({ preventScroll: true });
    $("expand-log").onclick = (e) => {
      const boxes = [...$("st-log").querySelectorAll("details")];
      const open = boxes.some((d) => !d.open);
      boxes.forEach((d) => (d.open = open));
      e.currentTarget.textContent = open ? "Collapse all" : "Open all";
    };
    $("st-content")
      .querySelectorAll("[data-trace-choice]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            const n = Number(b.dataset.traceChoice);
            select(n);
            renderLog();
            $("st-content")
              .querySelector('[data-trace-choice="' + n + '"]')
              .focus({ preventScroll: true });
          }),
      );
  }
  async function transfer(button) {
    if (locked) return;
    locked = true;
    const saved = run;
    const id = "ST-" + crypto.randomUUID().slice(0, 12).toUpperCase();
    const original = button.innerHTML;
    button.disabled = true;
    button.textContent = "Opening inbox…";
    const controls = [
      ...$("st-intro").querySelectorAll("button,input"),
      ...document.querySelectorAll("[data-trace-choice]"),
    ];
    controls.forEach((el) => (el.disabled = true));
    try {
      let result = await window.demoRequest("/api/process", {
        mode: "demo",
        ticket: { ...saved.start.ticket, ticket_id: id },
      });
      if (saved.reply) {
        result = await window.demoRequest("/api/followup", {
          mode: "demo",
          ticket_id: id,
          expected_revision: 0,
          expected_attempt: 1,
          event_id: crypto.randomUUID(),
          message: saved.reply,
        });
      }
      const same =
        result.route === saved.run.route &&
        result.owner === saved.run.owner &&
        result.issue_name === saved.run.issue_name;
      if (
        same &&
        result.draft &&
        saved.preview &&
        result.order?.order_id === saved.run.order?.order_id
      ) {
        edits.set(caseKey(result), {
          draft: saved.preview,
          note: "",
          generated: true,
          attempt: result.attempt,
          revision: 0,
        });
      }
      if (
        saved !== run ||
        !button.isConnected ||
        !["", "#trace", "#live"].includes(location.hash)
      )
        return;
      await showCase(result);
      feedback(
        same
          ? "The inbox checked the conversation again. Nothing has been sent."
          : "The inbox returned a different decision. Inspect the case before proceeding.",
        !same,
      );
    } catch (error) {
      button.parentElement?.querySelector(".st-error")?.remove();
      button.insertAdjacentHTML(
        "afterend",
        `<p class="st-error" role="alert">${html(error.message)} Check the inbox for ${id} before retrying.</p>`,
      );
    } finally {
      controls.forEach((el) => (el.disabled = false));
      button.disabled = false;
      button.innerHTML = original;
      locked = false;
    }
  }
  $("case-study").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-commit]");
    if (btn) transfer(btn);
  });
  $("turn-lang").onclick = (e) => {
    const lang = e.target.closest("button")?.dataset.lang;
    if (lang && lang !== language) reset(lang);
  };
  turns.onclick = (e) => {
    const v = e.target.closest("button")?.dataset.reply;
    if (v) select(Number(v));
  };
  $("turn-form").onsubmit = (e) => {
    e.preventDefault();
    if (input.value.trim()) select(-1, input.value.trim());
    else input.focus();
  };
  $("turn-reset").onclick = () => {
    select(0);
    input.focus({ preventScroll: true });
  };
  $("try-damage").onclick = () => select(2);
  reset();
  return {
    begin,
    renderLog,
    setChat(value) {
      userTrace = value;
    },
    clearChat() {
      userTrace = false;
    },
  };
}
