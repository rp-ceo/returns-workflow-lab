export const $ = (id) => document.getElementById(id);
export const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (letter) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        letter
      ],
  );
export const repo = "https://github.com/rp-ceo/returns-workflow-lab";
export const source = (file, name = "View source") =>
  `<a data-file="${file}" href="${repo}/blob/main/${file}" class="st-link" target="_blank" rel="noopener">${escape(name)} ${icon("external")}</a>`;
export const moneyLabel = (n) =>
  new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n);
export const format = (n) =>
  new Intl.NumberFormat("en-IE", { maximumFractionDigits: 2 }).format(n);
export const label = (route) =>
  ({
    return_instructions_draft: "Return draft",
    tracking_update_draft: "Tracking draft",
    order_reference_request_draft: "Ask for order ID",
    human_review: "Investigation",
    delivery_status: "Delivery status",
    return_request: "Return request",
    other: "Other",
    no_extraction: "Not classified",
  })[route] || String(route || "—").replaceAll("_", " ");
export const hold = "human_review";
const strokes = {
  arrow: "M4 12h16m-7-7 7 7-7 7",
  send: "M12 21V4m-7 7 7-7 7 7",
  external: "M5 19 19 5M6 5h13v13",
  down: "m6 9 6 6 6-6",
  reset: "M3 5v6h6M3 11a9 9 0 1 1 2.2 7",
  check: "m4 13 5 5L20 6",
  branch: "M5 21v-6c0-4 3-6 7-6h8M14 3l6 6-6 6M5 3v4",
  split: "M4 20 19 5m-9 0h9v9M4 5l4 4m7 7 4 4h-7m7 0v-7",
  alert: "M12 3 2 21h20L12 3m0 7v4m0 3v.5",
  desk: "M3 4h18v16H3zm6 0v16m3-11h6m-6 4h4",
  play: "m7 4 13 8-13 8z",
  menu: "M3 8h18M3 16h18",
  clear: "m5 5 14 14M19 5 5 19",
  box: "m12 2 9 5v10l-9 5-9-5V7zm0 10 9-5M3 7l9 5v10M7 4l9 5",
  note: "M5 3h14v18H5zm4 5h6m-6 4h6m-6 4h3",
  lock: "M5 10h14v11H5zm3 0V7a4 4 0 0 1 8 0v3m-4 5v2",
  claim: "M3 8h18v12H3zm5 0V4h8v4m-8 5h8",
  cash: "M2 5h20v14H2zM2 10h20m-16 5h4",
  boot: "M4 3h8l-1 8 8 3c2 1 2 3 2 6H3v-6zM3 17h18",
  plus: "M4 12h16M12 4v16",
  stop: "M9 3 3 9v6l6 6h6l6-6V9l-6-6ZM12 8v5m0 3v.2",
  code: "m7 6-6 6 6 6m10-12 6 6-6 6m-3-15-4 18",
};
export const icon = (name) =>
  `<svg class="st-icon" aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${strokes[name]}"/></svg>`;
export const action = (target, text, kind = "st-link", symbol = "arrow") =>
  `<a class="${kind}" href="#${target}">${escape(text)} ${icon(symbol)}</a>`;
export const title = (eyebrow, heading, summary = "") =>
  `<div class="st-heading"><div class="kicker">${eyebrow}</div><h1>${heading}</h1>${summary ? `<p>${summary}</p>` : ""}</div>`;
export const tabGroup = (name, items, selected) =>
  `<div class="st-segment" role="group" aria-label="${escape(name)}">${items.map(([id, text]) => `<button type="button" data-option="${escape(id)}" aria-pressed="${id === selected}">${escape(text)}</button>`).join("")}</div>`;
export const step = (v, i) => String(v).padStart(i || 2, "0");
export const readFile = async (name) => {
  const res = await (window.offlineDesk?.read || fetch)(name);
  if (!res.ok)
    throw new Error(
      "Could not load the sample. Check your connection and retry.",
    );
  return res.json();
};
