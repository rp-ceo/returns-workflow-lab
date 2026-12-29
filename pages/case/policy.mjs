import { checker } from "../ai/check.mjs";
import { $, label, hold, title, icon, action, moneyLabel } from "./ui.mjs";

const countries = { ES: "Spain", DE: "Germany", PT: "Portugal", FR: "France" };
export function comparePolicy(data, proposed) {
  const base = checker(data);
  const trial = checker({ ...data, policy: proposed });
  const rows = Object.values(data.orders).map((order) => {
    const ticket = {
      ticket_id: "TEST-" + order.order_id,
      order_id: order.order_id,
      sender_email: order.customer_email,
      message: "Can I return this item?",
    };
    const before = base(ticket),
      after = trial(ticket);
    const age = order.delivered_at
      ? Math.round(
          (Date.parse(data.policy.reference_date) -
            Date.parse(order.delivered_at)) /
            86400000,
        )
      : null;
    return { order, age, before, after, changed: before.route !== after.route };
  });
  const moved = rows.filter((r) => r.changed);
  return {
    rows,
    changed: moved.length,
    toReview: moved.filter((r) => r.after.route === hold).length,
    toDraft: moved.filter((r) => r.before.route === hold).length,
    value: moved.reduce((total, row) => total + row.order.total_eur, 0),
    current: rows.filter((r) => r.before.route === hold).length,
    expected: rows.filter((r) => r.after.route === hold).length,
  };
}

export function policy(body, catalog) {
  const base = catalog.policy;
  const field = (id, name, max, num, suffix) =>
    `<label for="${id}"><span>${name}</span><output id="${id}-value"></output></label><input type="range" id="${id}" name="${id}" min="0" max="${max}" step="1" value="${num}"/><div class="ends"><span>0</span><span>${max} ${suffix}</span></div>`;
  body.innerHTML =
    title(
      "Policy lab · Isolated simulation",
      "Who qualifies for a draft?",
      "Compare the same return request across six fictional orders. Change one rule at a time. The inbox and the original policy stay untouched.",
    ) +
    `
 <div class="policy-grid"><form id="st-policy" class="st-panel">
 <div class="kicker">Proposed policy</div>
 ${field("val-cap", "Maximum order value", 400, base.manual_review_above_eur, "EUR")}
 ${field("day-cap", "Return window", 90, base.return_window_days, "days")}
 <fieldset><legend>Countries covered</legend>${Object.entries(countries)
   .map(
     ([id, c]) =>
       `<label><input type="checkbox" name="countries" value="${id}" ${base.supported_countries.includes(id) ? "checked" : ""}>${c}</label>`,
   )
   .join("")}</fieldset>
 <button type="button" class="st-button primary" id="more-value">Try a €300 limit ${icon("arrow")}</button>
 <button type="reset" class="st-link">${icon("reset")} Reset to baseline</button>
 </form>
 <section id="policy-result" aria-live="polite"></section></div>
 <div class="st-end"><div><h2>Automation coverage is a policy decision.</h2><p>A higher threshold shifts work from investigation to draft approval. A draft still needs a person. Order value is exposure, never savings or prevented loss.</p></div>${action("impact", "Model staff capacity")}</div>`;
  const form = $("st-policy");
  const describe = (run) =>
    run.route === hold ? run.issue_name : label(run.route);
  function draw() {
    const value = $("val-cap").valueAsNumber,
      days = $("day-cap").valueAsNumber;
    const codes = new FormData(form).getAll("countries");
    const proposed = {
      ...base,
      return_window_days: days,
      manual_review_above_eur: value,
      supported_countries: codes,
    };
    const result = comparePolicy(catalog, proposed);
    $("val-cap-value").textContent = moneyLabel(value);
    $("day-cap-value").textContent = days + (days === 1 ? " day" : " days");
    $("policy-result").innerHTML = `<div class="st-ink">
  <div class="kicker">Investigation workload · same ${result.rows.length} orders</div>
  <div class="policy-delta"><b>${result.current} ${icon("arrow")} ${result.expected}</b><span>${result.changed} route change${result.changed === 1 ? "" : "s"}<br>${moneyLabel(result.value)} in affected orders</span></div>
  <div class="prev-line">${result.toReview} moved to investigation · ${result.toDraft} newly eligible for drafts</div></div>
  <div class="smooth-scroll"><table class="policy-table"><thead><tr><th>Order</th><th>Delivered</th><th>Current</th><th>Proposed</th></tr></thead><tbody>${result.rows.map(({ order, before, after, age, changed }) => `<tr class="${changed ? "affected" : ""}"><th scope="row">${order.order_id}<small>${order.country} · ${moneyLabel(order.total_eur)}</small></th><td>${age === null ? "In transit" : age + " days ago"}</td><td>${describe(before)}</td><td>${changed ? icon("arrow") : ""} ${describe(after)}</td></tr>`).join("")}</tbody></table></div>
   <p class="note-text">Current · ${moneyLabel(base.manual_review_above_eur)} inclusive · ${base.return_window_days} days · ${base.supported_countries.join(", ")}. Reference date ${base.reference_date}. All orders have matching senders.</p>`;
  }
  $("more-value").onclick = () => {
    $("val-cap").value = "300";
    draw();
  };
  form.oninput = draw;
  form.onreset = (e) => {
    e.preventDefault();
    for (const field of form.querySelectorAll("input")) {
      if (field.type === "checkbox") field.checked = field.defaultChecked;
      else field.value = field.defaultValue;
    }
    draw();
  };
  form.onsubmit = (e) => e.preventDefault();
  draw();
}
