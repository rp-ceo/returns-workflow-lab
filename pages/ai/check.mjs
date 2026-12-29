import { reader } from "./intent.mjs";

export function checker(data) {
  const read = reader(data);
  const { policy, orders, owners, checks, teams, titles } = data;
  return (ticket) => {
    const parsed = read(ticket);
    const result = {
      ticket,
      policy,
      extraction: { language: parsed.language, category: parsed.category },
      flags: parsed.flags,
      requests: parsed.requests || [],
      reading: {
        evidence: parsed.evidence || {},
        examples: parsed.examples || [],
        match: parsed.match,
        normalized: parsed.normalized,
        reference: parsed.reference,
      },
      order: null,
      checks: [],
      route: "human_review",
    };

    function check(label, passed, detail) {
      const [code, issue] = checks[label];
      result.checks.push({ code, label, passed, detail });
      if (!passed && !result.issue_name) {
        result.issue_name = issue;
        result.reason = detail;
        result.owner = teams[issue] || "Customer support";
      }
      return passed;
    }

    function hold(issue) {
      const [owner, reason] = owners[issue];
      return { ...result, issue_name: issue, owner, reason };
    }

    function draft(route, reason) {
      return {
        ...result,
        route,
        issue_name: titles[route],
        owner: "Customer support",
        reason,
      };
    }

    if (parsed.override) {
      check(
        "Instruction override check",
        false,
        "The message asks to bypass a store rule.",
      );
      return result;
    }
    if (parsed.flags.length) return hold(parsed.flags[0]);
    if (
      !check(
        "Intent confidence",
        parsed.category !== "other",
        "Clarify the question before preparing a reply.",
      )
    )
      return result;
    if (
      !check(
        "One consistent order reference",
        !parsed.conflict,
        "Confirm one order before sharing details.",
      )
    )
      return result;
    const order = orders[parsed.reference];
    if (parsed.reference) {
      if (
        !check(
          "Order exists",
          Boolean(order),
          "Check the reference. No matching order was found.",
        )
      )
        return result;
      if (
        !check(
          "Customer email matches",
          order.customer_email === ticket.sender_email.toLowerCase(),
          "The sender does not match the order owner.",
        )
      )
        return result;
      if (!parsed.ownership) {
        const { customer_email, ...facts } = order;
        result.order = facts;
      }
    }
    if (parsed.ownership) return hold("Account verification");
    if (parsed.extra) return hold("Unclear detail");
    if (!order)
      return draft(
        "order_reference_request_draft",
        "Ask for the order number before checking the record.",
      );
    if (parsed.category === "delivery_status")
      return draft(
        "tracking_update_draft",
        "The sender matches the order. Share only the recorded status and tracking code.",
      );
    if (
      !check(
        "Delivered order",
        order.status === "delivered" && Boolean(order.delivered_at),
        "The return window starts on delivery.",
      )
    )
      return result;
    const days =
      (Date.parse(policy.reference_date) - Date.parse(order.delivered_at)) /
      86400000;
    const limit = policy.return_window_days;
    const threshold = policy.manual_review_above_eur;
    check(
      "Within return window",
      days >= 0 && days <= limit,
      `${days} days since delivery. The limit is ${limit} days.`,
    );
    check(
      "Within value threshold",
      order.total_eur <= threshold,
      `Orders over €${threshold} need review.`,
    );
    check(
      "Supported country",
      policy.supported_countries.includes(order.country),
      "The store has no standard returns process for this country.",
    );
    if (result.issue_name) return result;
    return draft(
      "return_instructions_draft",
      "The order passes the policy checks. Confirm the item and its condition before giving instructions.",
    );
  };
}
