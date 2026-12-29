# Where the system gets it wrong

The unit of review is the whole decision. Count the route, the destination and the words shown to a shopper separately. A good aggregate score can conceal a risky decision.

| Example | What happened | Change or decision | Retest |
| --- | --- | --- | --- |
| SHOP-029 · jacket return plus a second card charge | A prior build prepared return instructions. | Search for concerns across the entire message, even after finding an ordinary return. Hold for Payments. | [Customer cases](../data/customer-cases.json), both sentence orders in [mixed requests](../data/mixed-cases.json) |
| “It's not damaged, just too big.” | A damage keyword could override fit. | Scope negation to the relevant clause. Keep a later positive fault or charge active. | [Positive and negative controls](../tests/test_second_turn.py) |
| PAIR-06-1 · “El asa se cayó” | The earlier system held the bag return for general support. Route correct, destination wrong. | Combine component and failure language. Route to Claims. | [Paired stress cases](../data/stress.json), CHECK-20 and CHECK-22 in [contrasts](../data/contrasts.json) |
| SHOP-007 and SHOP-009 | Labels expect ordinary drafts for refund and label questions. The store requires a person. | Count both disagreements. Have a merchant distinguish an information request from a request for action before changing the policy. | Preserve the original [labels](../data/customer-cases.json) |
| COLD-08 · “La funda del móvil no me vale” | All three methods send a routine return to staff. | Keep the error visible. Collect fresh examples of fit, suitability and faulty goods before changing a threshold. | Reserve a new blinded sample with contrast cases. |
| COLD-11 · courier collection | The classifier holds a routine tracking question. Recorded Qwen chooses the expected route. | Check whether a proposed tracking reply actually has an available scan. | Review unclear pickup versus tracking questions with independent labels. |
| COLD-07 · shirt too small | Recorded Qwen treated a fit issue as damage. The classifier did better on this example. | Check errors in both directions before switching models. | Compare the same inputs and common policy on a new sample. |

## What would change the decision?

First, a support lead should label ambiguous cases without seeing the predicted result. Retain disagreements and version the labels. Second, test each proposed change with a paired positive and negative case in both languages. Third, compare against untouched conversations with all messages from one thread kept together. Monitor edits, wrong promises and repeat contacts independently of the route.

The [inbox tests](../tests/test_inbox.py) and [additional checks](../tests/test_second_turn.py) exercise approval conflicts and receipt handling. A passing test proves one property on its inputs. It cannot establish that the same logic will cover a new merchant's terminology.
