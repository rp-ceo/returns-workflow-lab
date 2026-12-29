"use strict";

const quantity = (n) =>
  new Intl.NumberFormat("en-IE", { maximumFractionDigits: 2 }).format(n);

function capacity(inputs) {
  const { volume, share, manual, assisted, rework, repeat, hourly, overhead } =
    inputs;
  const used = (volume * share) / 100;
  const extra = (used * rework) / 100;
  const gross = (used * (manual - assisted)) / 60;
  const correction = (extra * repeat) / 60;
  const hours = gross - correction;
  const perDraft =
    ((manual - assisted - (rework * repeat) / 100) * hourly) / 60;
  const cost = used > 0 ? overhead / used : null;
  const needed = perDraft > 0 ? Math.ceil(overhead / perDraft - 1e-10) : null;
  return {
    used,
    extra,
    gross,
    correction,
    hours,
    value: hours * hourly,
    net: hours * hourly - overhead,
    perDraft,
    cost,
    needed: needed === null ? null : Math.max(0, needed),
  };
}

function sensitivity(inputs, base) {
  const rows = [
    [
      "share",
      "Usable drafts",
      Math.max(0, inputs.share - 15),
      Math.min(100, inputs.share + 15),
      "%",
    ],
    [
      "assisted",
      "Minutes with a draft",
      Math.max(0, inputs.assisted - 2),
      inputs.assisted + 2,
      " min",
    ],
    [
      "rework",
      "Repeat contacts per 100",
      Math.max(0, inputs.rework - 10),
      Math.min(100, inputs.rework + 10),
      "",
    ],
    [
      "overhead",
      "Operating cost",
      inputs.overhead * 0.5,
      inputs.overhead * 1.5,
      " EUR",
    ],
    [
      "volume",
      "Monthly requests",
      Math.round(inputs.volume * 0.5),
      Math.round(inputs.volume * 1.5),
      "",
    ],
  ].map(([key, name, low, high, unit]) => ({
    name,
    alternatives: [low, high].map((n) => ({
      label: quantity(n) + unit,
      net: capacity({ ...inputs, [key]: n }).net,
    })),
  }));
  const bound = Math.max(
    1,
    Math.abs(base.net),
    ...rows.flatMap((row) => row.alternatives.map((v) => Math.abs(v.net))),
  );
  const panel = byId("sensitivity");
  panel.replaceChildren();
  for (const row of rows) {
    const group = element("div", null, "sens-group");
    group.append(element("b", row.name));
    for (const option of row.alternatives) {
      const line = element("div", null, "sens-line");
      const bar = element("span", null, "sens-bar");
      const fill = element("i", null, option.net < 0 ? "minus" : "positive");
      fill.style.width = (Math.abs(option.net) * 50) / bound + "%";
      bar.append(fill);
      line.append(
        element("span", option.label),
        bar,
        element("strong", money(option.net)),
      );
      group.append(line);
    }
    panel.append(group);
  }
}

function updateEstimate() {
  const form = byId("cost-model"),
    output = byId("model-result");
  output.replaceChildren();
  byId("sensitivity").replaceChildren();
  if (!form.checkValidity()) {
    output.textContent = "Check each input. Rates must be between 0 and 100%.";
    byId("sensitivity").textContent =
      "Complete the assumptions above to compare values.";
    return;
  }
  const inputs = Object.fromEntries(
    [...form.querySelectorAll("input")].map((field) => [
      field.id,
      field.valueAsNumber,
    ]),
  );
  const r = capacity(inputs);
  output.classList.toggle("loss", r.net < 0);
  output.append(
    element(
      "strong",
      quantity(Math.abs(r.hours)) +
        (r.hours < 0 ? " extra hour" : " hour") +
        (Math.abs(r.hours) === 1 ? "" : "s") +
        (r.hours < 0 ? "" : " freed"),
    ),
    element("span", money(r.net) + " net capacity value"),
  );
  const facts = element("dl", null, "capacity-values");
  for (const [key, value] of [
    ["Usable drafts", quantity(r.used)],
    ["Gross time released", quantity(r.gross) + " h"],
    ["Extra contacts", quantity(r.extra)],
    [
      "Rework",
      quantity(r.correction) + " h · " + money(r.correction * inputs.hourly),
    ],
    ["Value of time after rework", money(r.value)],
    ["Operating cost", money(inputs.overhead)],
    ["Cost per usable draft", r.cost === null ? "No drafts" : money(r.cost)],
  ]) {
    const item = element("div");
    item.append(element("dt", key), element("dd", value));
    facts.append(item);
  }
  output.append(facts);
  const breakEven =
    r.needed === null
      ? "No positive contribution per draft. More volume cannot produce a gain at these settings."
      : "Break-even requires " +
        quantity(r.needed) +
        (r.needed === 1
          ? " usable draft per month."
          : " usable drafts per month.") +
        (r.needed > inputs.volume
          ? " Even 100% coverage falls short at this volume."
          : r.needed > r.used
            ? " The current share falls short."
            : "");
  output.append(element("p", breakEven));
  sensitivity(inputs, r);
}
function bindPilot() {
  const form = byId("cost-model");
  form.oninput = updateEstimate;
  form.onreset = (e) => {
    e.preventDefault();
    for (const field of form.querySelectorAll("input"))
      field.value = field.defaultValue;
    updateEstimate();
  };
  form.onsubmit = (e) => e.preventDefault();
  byId("loss-scenario").onclick = () => {
    form.reset();
    byId("rework").value = 45;
    updateEstimate();
  };
}
