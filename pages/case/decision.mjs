import { fold } from "../ai/intent.mjs";
import { label, hold, icon, escape as html, step, moneyLabel } from "./ui.mjs";

export const prompts = {
  en: [
    "Can I return my green boots? They're a size too big.",
    "I haven't worn them.",
    "Actually, the sole has split.",
    "I was charged twice.",
    "No damage, just the wrong size.",
  ],
  es: [
    "¿Puedo devolver mis botas verdes? Me quedan grandes.",
    "No las he usado.",
    "La suela se ha despegado.",
    "Me han cobrado dos veces.",
    "No tienen daños, solo me equivoqué de talla.",
  ],
};

export const choices = [
  ["Unworn", "boot"],
  ["Damage", "alert"],
  ["Double charge", "cash"],
  ["No damage", "check"],
];

export function acknowledgement(data, reply) {
  return (
    reply.length <= 100 &&
    new RegExp("^(?:" + data.thanks + ")$").test(
      fold(reply).replace(/^[ \n.!¡,🙏👍]+|[ \n.!¡,🙏👍]+$/gu, ""),
    )
  );
}

export function evaluate(check, data, language, reply = "") {
  const first = prompts[language][0];
  const order = data.orders["ORD-1001"];
  const ticket = {
    ticket_id: "BOOT",
    order_id: order.order_id,
    sender_email: order.customer_email,
    message: first,
  };
  const start = check(ticket);
  const ack = acknowledgement(data, reply);
  const turns = reply && !ack ? [first, reply] : [first];
  const run =
    turns.length > 1 ? check({ ...ticket, message: turns.join("\n") }) : start;
  return { start, run, turns, reply, version: turns.length, ack };
}

export function destination(run) {
  if (run.route !== hold)
    return run.route === "return_instructions_draft"
      ? "Return draft ready"
      : label(run.route);
  return run.owner === "Customer support"
    ? "Operator review"
    : run.owner + " investigation";
}

export function explain(run) {
  const issue = run.issue_name;
  if (issue === "Damaged item")
    return "A reported defect needs a condition check. Claims should inspect the item before anyone offers a return.";
  if (issue === "Payment issue")
    return "A payment concern takes priority. Payments must check the transactions before support replies.";
  if (run.route === "return_instructions_draft")
    return "The order meets the store’s return rules. An operator still needs to check the wording.";
  return run.reason;
}

export const previousState = (state) =>
  state.ack
    ? "V1 still active · acknowledgement only"
    : state.version === 1
      ? "Customer support"
      : state.run.route === hold
        ? "V1 draft blocked"
        : "V1 draft replaced";

function evidence(example) {
  return `“${example.example}” · ${label(example.category)} · cosine ${example.similarity.toFixed(3)} (minimum ${example.threshold.toFixed(2)}), lead ${example.gap.toFixed(3)} (minimum ${example.margin.toFixed(2)}). Similarity measures shared text features, not the probability of a correct answer.`;
}
const value = (name, v) => [name, String(v)];
export function trace(run, context = {}) {
  const { reading, extraction, flags, checks, order, policy } = run;
  const { reply, ack, preview } = context;
  const found = (name) => checks.find((c) => c.label === name);
  const consistency = found("One consistent order reference");
  const lookup = found("Order exists");
  const rules = checks.filter((c) =>
    [
      "Delivered order",
      "Within return window",
      "Within value threshold",
      "Supported country",
    ].includes(c.label),
  );
  const stopped = run.route === hold;
  const skipped = "Skipped";
  const bypass = found("Instruction override check");
  const status = (id) => (id ? "Checked" : skipped);
  const model = reading.match;
  const route = destination(run);
  const intent = extraction.category;
  const risk = flags.length || bypass;
  const lines = (context.turns || run.ticket.message.split("\n")).map((m, i) =>
    value("Message " + (i + 1), m),
  );
  if (ack) lines.push(value("Acknowledgement", reply));
  return [
    [
      "Customer conversation",
      lines.length + " message" + (lines.length > 1 ? "s" : ""),
      lines,
      "Read",
    ],
    [
      "Text processing",
      bypass
        ? "Override detected"
        : extraction.language === "es"
          ? "Spanish"
          : "English",
      [
        value(
          "Normalized text",
          reading.normalized || "Bypass request stopped before extraction.",
        ),
        value(
          "Input check",
          bypass
            ? "Instruction override. No model used."
            : "Lowercase, accent folding and apostrophe cleanup. The original message stays intact.",
        ),
      ],
      bypass ? "Stopped" : "Checked",
    ],
    [
      "Intent classification",
      bypass ? "Blocked" : label(intent),
      bypass
        ? []
        : [
            value("Category", label(intent)),
            value(
              "Request signals",
              run.requests.map(label).join(" + ") || "No routine request",
            ),
            value(
              "Source",
              model
                ? "Nearest labelled example"
                : intent === "other"
                  ? "No single supported intent"
                  : "Phrase rules",
            ),
            ...(model ? [value("Match", evidence(model))] : []),
          ],
      bypass ? skipped : status(true),
    ],
    [
      "Risk detection",
      bypass ? "Earlier stop" : flags.join(" · ") || "No active flag",
      bypass
        ? []
        : [
            value(
              "Concerns",
              flags.join(", ") || "No positive risk signal matched.",
            ),
            ...Object.entries(reading.evidence).map(([issue, text]) =>
              value(issue, "“" + text + "”"),
            ),
            ...reading.examples.map((m) => value("Example match", evidence(m))),
            value(
              "Priority",
              "An active risk can block drafting even when the shopper also asks for a routine return.",
            ),
          ],
      bypass ? skipped : risk ? "Flagged" : "Checked",
    ],
    [
      "Order lookup",
      order
        ? order.order_id + " · " + label(order.status)
        : lookup
          ? "Not verified"
          : consistency && !consistency.passed
            ? "Conflicting references"
            : "No lookup",
      [
        value("Reference", reading.reference || "Not extracted"),
        ...(order
          ? [
              value(
                "Record",
                moneyLabel(order.total_eur) +
                  " · " +
                  order.country +
                  " · " +
                  label(order.status),
              ),
              value("Delivered", order.delivered_at || "No delivery recorded"),
            ]
          : []),
        ...checks
          .filter((c) =>
            /^(Order exists|Customer email matches|One consistent order)/.test(
              c.label,
            ),
          )
          .map((c) => value(c.label, c.passed ? "Passed" : c.detail)),
        ...(!lookup
          ? [
              value(
                "Why",
                risk
                  ? "The concern stopped the flow before the lookup. The order shown above is only the starting context."
                  : run.reason,
              ),
            ]
          : []),
      ],
      lookup ? (order ? "Verified" : "Stopped") : skipped,
    ],
    [
      "Policy validation",
      !rules.length
        ? "No return checks"
        : rules.filter((c) => c.passed).length +
          " of " +
          rules.length +
          " passed",
      rules.length
        ? [
            ...rules.map((c) =>
              value(
                c.label,
                (c.passed ? "Pass" : "Fail") +
                  (c.passed && c.label !== "Within return window"
                    ? ""
                    : " · " + c.detail),
              ),
            ),
            value(
              "Limits",
              moneyLabel(policy.manual_review_above_eur) +
                " · " +
                policy.return_window_days +
                " days · " +
                policy.supported_countries.join(", "),
            ),
            value("Reference date", policy.reference_date),
          ]
        : [
            value(
              "Why",
              risk
                ? "Review takes priority over eligibility."
                : "No verified return to evaluate.",
            ),
          ],
      rules.length
        ? rules.every((c) => c.passed)
          ? "Passed"
          : "Stopped"
        : skipped,
    ],
    [
      "Routing decision",
      route,
      [
        value("Owner", run.owner),
        value("Issue", run.issue_name),
        value("Decision", run.reason),
      ],
      stopped ? "On hold" : "Routed",
    ],
    [
      stopped ? "Human escalation" : "Draft generation",
      stopped
        ? "No sendable draft"
        : preview
          ? "Preview available"
          : "No preview",
      [
        value(
          "Output",
          stopped
            ? "Create a review task for " +
                run.owner +
                ". No customer draft is eligible for approval."
            : preview ||
                "Use the standard inbox template if a neural draft is unavailable.",
        ),
        ...(context.writer && !stopped
          ? [value("Writer", context.writer)]
          : []),
      ],
      stopped ? "Escalate" : preview ? "Drafted" : "Check",
    ],
    [
      "Human approval",
      stopped ? "Unavailable" : "Operator required",
      [
        value(
          "Action",
          stopped
            ? "Investigate in the inbox. The operator cannot approve a blocked draft."
            : "Edit, approve or hold the draft in the inbox.",
        ),
        value(
          "Boundary",
          "Approval changes the local record only. No emails or refunds are issued.",
        ),
      ],
      stopped ? skipped : "Pending",
    ],
  ];
}

export function renderTrace(current, old = null, open = new Set([6])) {
  return current
    .map(([name, summary, rows, status], i) => {
      const changed =
        old &&
        (old[i][1] !== summary ||
          old[i][3] !== status ||
          (i === 7 && JSON.stringify(old[i][2]) !== JSON.stringify(rows)));
      const inactive = status === "Skipped";
      return `<details class="point ${inactive ? "bypassed" : ""} ${changed ? "changed" : ""}" data-point="${i}" ${open.has(i) ? "open" : ""}>
    <summary><span class="node">${step(i + 1)}</span><span class="point-name">${name}${changed ? "<i>Changed</i>" : ""}</span><span class="point-value">${html(summary)}</span><span class="point-status">${html(status)}</span>${icon("down")}</summary>
    <dl>${(changed ? [value("V1", old[i][1] + " · " + old[i][3])] : [])
      .concat(
        rows.length
          ? rows
          : [value("Reason", "An earlier check stopped this step.")],
      )
      .map(([k, v]) => `<div><dt>${html(k)}</dt><dd>${html(v)}</dd></div>`)
      .join("")}</dl>
   </details>`;
    })
    .join("");
}
