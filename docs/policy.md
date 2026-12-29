# What can the assistant propose?

The [fictional store](../data/policy.json) evaluates orders on 22 October 2026. Only English and Spanish are in scope. The four routes are an order-reference question, return instructions, a tracking update and human review. Every draft needs a person. Review means the routine draft is withheld.

## Decision order

| Situation | Next step |
| --- | --- |
| Apparent policy override, invalid model structure or failed lookup | Hold for review and expose the failure. Do not invent facts. |
| A fault, safety problem, duplicate charge or other unresolved concern | Block the ordinary draft. Preserve the evidence and choose the responsible team. These checks may precede order lookup. |
| Unclear request, conflicting references or ambiguous ownership | Ask staff to resolve the uncertainty before disclosing order details. |
| Supported routine request missing a reference | Ask for the order number without exposing a customer's order. |
| Unknown order or sender mismatch | Withhold order details. The synthetic email comparison is only a consistency check. |
| Tracking request with matching data | Draft the available status. Avoid inventing a delivery time. |
| Ordinary return | Require delivery, 0–30 days inclusive, ES, FR or DE, and order total at most €150. A €299 order needs a team lead. A country outside scope or a late request goes to merchant operations. |

The [signals](../signals.py) file lists the issues and destinations. A double charge belongs with Payments. A split sole belongs with Claims. An in-transit return needs Carrier support. Routing to the wrong specialist is an error even if the system correctly withholds a draft.

## When new information arrives

- “They're too big” followed by “I haven't worn them” can keep a draft eligible. Use only the new version.
- “The sole has split” disables routine approval. “No damage to the box, but the sole has split” still reports a defect.
- A simple thank-you need not invalidate an existing approval. A manual hold stays in force until the proper review action.
- A receipt can be confirmed only when the warehouse fixture matches the ticket and order. A review note alone cannot establish physical return.

## Testing a policy change

The case study's Policy Lab runs a temporary rule against six synthetic order records. The desk also previews a different value limit on the latest eligible assessments. The populations differ. Moving a €299 order into the draft queue changes exposure to review and still requires approval. No order is refunded and no amount is a measured saving.

The [failure log](errors.md) shows why labels and policy sometimes disagree. Preserve the original expectation, have a domain owner adjudicate it and version any subsequent change.
