"use strict";

function updateEstimate() {
  const output = byId("model-result");
  output.replaceChildren();
  if (!byId("cost-model").checkValidity()) {
    output.textContent = "Check each input. Rates must be between 0 and 100%.";
    return;
  }
  const value = (id) => byId(id).valueAsNumber;
  const used = (value("volume") * value("share")) / 100;
  const repeats = (used * value("rework")) / 100;
  const minutes = used * (value("manual") - value("assisted"));
  const correction = repeats * value("repeat");
  const hours = (minutes - correction) / 60;
  const net = hours * value("hourly") - value("overhead");
  const format = (value) =>
    new Intl.NumberFormat("en-IE", { maximumFractionDigits: 2 }).format(value);
  output.append(
    element(
      "strong",
      format(Math.abs(hours)) + (hours < 0 ? " extra hours" : " hours freed"),
    ),
    element("span", money(net) + " net capacity value"),
    element(
      "p",
      format(used) +
        " usable drafts · " +
        format(repeats) +
        " extra contacts. Handling time changes by " +
        format(minutes / 60) +
        " hours before " +
        format(correction / 60) +
        " hours of rework.",
    ),
  );
  const perDraft =
    ((value("manual") -
      value("assisted") -
      (value("rework") / 100) * value("repeat")) *
      value("hourly")) /
    60;
  const needed = perDraft > 0 ? Math.ceil(value("overhead") / perDraft) : null;
  output.append(
    element(
      "p",
      needed === null
        ? "Each assisted case consumes at least as much staff value as it frees."
        : "Break-even requires " + format(needed) + " usable drafts per month.",
    ),
  );
}
function bindPilot() {
  byId("cost-model").oninput = updateEstimate;
  byId("cost-model").onreset = () => queueMicrotask(updateEstimate);
  byId("cost-model").onsubmit = (event) => event.preventDefault();
}
