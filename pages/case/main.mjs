import { $, repo, icon, action, title } from "./ui.mjs";
import { story } from "./story.mjs";
import { lab } from "./lab.mjs";
import { policy } from "./policy.mjs";
import { chapter, sources } from "./chapters.mjs";

const directory = [
  [
    "Explore",
    ["live", "Overview"],
    ["playground", "Live playground"],
    ["trace", "Decision trace"],
    ["inbox", "Operations workspace"],
  ],
  [
    "Inspect",
    ["architecture", "How it works"],
    ["evaluation", "Evaluation lab"],
    ["failures", "Failure analysis"],
    ["reliability", "Engineering reliability"],
  ],
  [
    "Plan",
    ["policy", "Policy lab"],
    ["impact", "Business impact"],
    ["pilot", "Pilot design"],
    ["project", "Ownership & source"],
  ],
];
const routes = Object.fromEntries(directory.flatMap(([, ...links]) => links));
const shell = {
  queue: "inbox",
  workflow: "workflow",
  checks: "checks",
  pilot: "calculator",
  live: "playground",
};
const localViews = {
  ...Object.fromEntries(
    Object.entries(shell).map(([view, hash]) => [hash, view]),
  ),
  impact: "pilot",
};
const topic = () => location.hash.slice(1).toLowerCase();
function closeMenu() {
  $("st-directory").hidden = true;
  for (const id of ["st-more", "st-mobile"])
    $(id).setAttribute("aria-expanded", "false");
}
function menu() {
  document
    .querySelectorAll(".study [data-icon]")
    .forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
  $("st-directory").innerHTML =
    directory
      .map(
        ([group, ...items]) =>
          `<div><span class="kicker">${group}</span>${items.map(([target, link]) => action(target, link)).join("")}</div>`,
      )
      .join("") +
    `<div class="st-mobile-repo"><a class="st-link" href="${repo}">GitHub ${icon("external")}</a></div>`;
  for (const id of ["st-more", "st-mobile"]) {
    $(id).onclick = () => {
      if (!$("st-directory").hidden) return closeMenu();
      $("st-directory").hidden = false;
      $(id).setAttribute("aria-expanded", "true");
      $("st-directory").querySelector("a").focus({ preventScroll: true });
    };
  }
  document.addEventListener("click", (event) => {
    if (!event.target.closest("#st-more,#st-mobile")) closeMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("st-directory").hidden) {
      document.querySelector(".st-bar [aria-expanded=true]")?.focus();
      closeMenu();
    }
  });
  $("st-directory").addEventListener("focusout", (e) => {
    if (e.relatedTarget && !e.relatedTarget.closest(".st-bar")) closeMenu();
  });
  const footer = document.createElement("footer");
  footer.className = "study st-footer st-width";
  footer.innerHTML = `<div><strong>Second Turn</strong><span>Product case study by Roman Petrov</span></div><div>${action("project", "Project notes")}<a href="${repo}" class="st-link" rel="noopener" target="_blank">GitHub ${icon("external")}</a></div>`;
  document.body.append(footer);
}
export function startCase({ catalog, check, warm }) {
  menu();
  sources();
  const demo = story({ catalog, check, warm });
  const body = $("st-content");
  const root = document.documentElement;
  let selected = "",
    updating = false;
  function display(next) {
    selected = next;
    root.dataset.chapter = next;
    $("case-study").hidden = [
      "inbox",
      "workflow",
      "checks",
      "calculator",
    ].includes(next);
    $("st-intro").hidden = next !== "live";
    body.hidden = next === "live" || $("case-study").hidden;
    body.innerHTML = "";
    const contentIsMain = ![
      "inbox",
      "calculator",
      "workflow",
      "checks",
      "impact",
      "playground",
      "live",
    ].includes(next);
    body.setAttribute("role", contentIsMain ? "main" : "region");
    body.setAttribute("aria-label", routes[next] || "Case study");
    $("st-intro").setAttribute("role", "region");
    $("st-intro").setAttribute("aria-label", "Interactive case study");
    document.querySelector(".st-skip").hidden = next !== "live";
    document.querySelectorAll(".st-bar a[href^='#']").forEach((a) => {
      if (a.hash === "#" + next) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    document.title =
      "Second Turn · " +
      (next === "live"
        ? "AI Decision Systems & Reliability"
        : routes[next] || "Operations workspace");
    if (next === "live") demo.begin();
    else if (next === "trace") {
      demo.renderLog();
      demo.begin();
    } else if (next === "policy") policy(body, catalog);
    else if (next === "playground") {
      warm().catch(() => {});
      body.innerHTML = title(
        "Live playground · EN / ES",
        "Start a conversation.",
        "Choose a fictional order and write as the shopper. Change the story with a follow-up, then inspect the store’s decision.",
      );
    } else if (next === "impact") {
      body.innerHTML = title(
        "Business impact · Illustrative scenario",
        "When does a draft pay off?",
        "Adjust the assumptions to see how much work a team gets back after repeat contacts. No production savings have been established.",
      );
      updateEstimate();
    } else if (["evaluation", "failures"].includes(next)) lab(body, next);
    else if (!body.hidden) chapter(body, next);
    if (next === "inbox") window.dispatchEvent(new Event("open-inbox"));
  }
  function navigate() {
    closeMenu();
    if (topic() === "turn-choice") {
      history.replaceState(null, "", "#live");
      if (selected !== "live") navigate();
      $("turn-choice").focus();
      return;
    }
    const next =
      Object.hasOwn(routes, topic()) || Object.hasOwn(localViews, topic())
        ? topic()
        : "live";
    updating = true;
    if (localViews[next] || next === "live")
      setView(localViews[next] || "live");
    const moveFocus =
      Boolean(selected) && document.activeElement?.closest(".study,.app-shell");
    display(next);
    if (moveFocus) {
      const target =
        next === "live"
          ? $("st-intro")
          : body.hidden
            ? document.querySelector(".app-shell main")
            : body;
      if (target) {
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
      }
    }
    updating = false;
    window.scrollTo(0, 0);
  }
  window.workspaceView = (view) => {
    if (updating) return;
    const next = shell[view];
    if (selected === next) return;
    history.replaceState(null, "", "#" + next);
    display(next);
    window.scrollTo(0, 0);
  };
  window.addEventListener("hashchange", navigate);
  $("chat-trace").addEventListener("click", () => {
    location.hash = "trace";
  });
  $("st-directory").addEventListener("click", (e) => {
    if (e.target.closest("[href='#trace']")) demo.clearChat();
  });
  $("st-intro").addEventListener("click", (e) => {
    if (e.target.closest("[href='#trace']")) demo.clearChat();
  });
  navigate();
  return demo;
}
