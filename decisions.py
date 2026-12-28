import json
from pathlib import Path

from routing import references
from workflow import TicketConflict, load_data, load_samples

DESTINATIONS = {"needs_review": "exceptions", "draft_ready": "draft_approval"}


def check_receipt(result):
    ticket = result["ticket"]
    refs, conflict = references(ticket)
    if result["mode"] != "demo" or conflict or len(refs) != 1:
        raise ValueError("A single verified demo order is required.")
    order = load_data()[1].get(next(iter(refs)))
    if (
        not order
        or order["customer_email"].casefold() != ticket["sender_email"].casefold()
    ):
        raise ValueError("The sender and order must match before checking a receipt.")
    path = Path(__file__).resolve().parent / "data/receipts.json"
    first = (result.get("messages") or [{"text": ticket["message"]}])[0]["text"]
    if not any(
        t["ticket_id"] == ticket["ticket_id"] and t["message"] == first
        for t in load_samples()
    ):
        raise ValueError("There is no warehouse record for this conversation.")
    for entry in json.loads(path.read_text(encoding="utf-8")):
        issues = {item["issue"] for item in result.get("flags", [])}
        if (
            entry["ticket_id"] == ticket["ticket_id"]
            and entry["order_id"] == order["order_id"]
            and entry["status"] == "received"
            and issues == {entry["issue"]}
        ):
            return entry
    raise ValueError(
        "No matching warehouse receipt. Leave the case open for follow-up."
    )


def next_review(payload, result, current, revision):
    action = payload.get("action")
    state = current["state"]
    note = payload.get("note", "")
    draft = payload.get("draft", current.get("draft"))
    if not isinstance(note, str) or len(note) > 1500:
        raise ValueError("The note must be text, up to 1500 characters.")
    note = note.strip()
    if draft is not None and (not isinstance(draft, str) or len(draft) > 4000):
        raise ValueError("Drafts must be text up to 4000 characters.")
    if result["draft"] is None and draft is not None:
        raise ValueError("A case without a draft cannot store a reply.")
    if action not in ("approve_draft", "verify_receipt") and not note:
        raise ValueError("Add a note describing the next step.")
    if action in ("release", "reopen") and note == current.get("note"):
        raise ValueError(
            "Explain what changed before reopening or releasing this case."
        )
    if action == "approve_draft":
        if state != "draft_ready" or not result["draft"]:
            raise ValueError("Only an open draft can be approved.")
        if not draft or not draft.strip():
            raise ValueError("A non-empty draft is required.")
        following = "approved"
    elif action == "hold":
        if state not in DESTINATIONS:
            raise TicketConflict("Reopen this decision before placing it on hold.")
        following = "needs_review"
    elif action == "mark_reviewed":
        if state != "needs_review" or result["draft"]:
            raise ValueError(
                "Only an exception without a held draft can be marked reviewed."
            )
        following = "reviewed"
    elif action == "release":
        if state != "needs_review" or not result["draft"]:
            raise ValueError("Only a held draft can be released.")
        following = "draft_ready"
        draft = current["draft"] or result["draft"]
    elif action == "reopen":
        if state in DESTINATIONS:
            raise ValueError("This case is already open.")
        following = "needs_review" if state != "approved" else "draft_ready"
        draft = current["draft"]
    elif action == "verify_receipt":
        if state != "reviewed":
            raise ValueError("Record the investigation before checking the receipt.")
        receipt = check_receipt(result)
        return {
            "state": "resolved",
            "revision": revision + 1,
            "draft": current["draft"],
            "receipt": receipt,
            "note": (
                f"Simulated warehouse receipt {receipt['receipt_id']} confirms "
                f"{receipt['item'].lower()} received for {receipt['order_id']}. "
                "No refund issued."
            ),
        }
    else:
        raise ValueError("Unknown review action.")
    return {"state": following, "revision": revision + 1, "draft": draft, "note": note}


def check_dispatch(payload, current):
    target = DESTINATIONS.get(current["state"])
    if (
        not target
        or payload.get("destination") != target
        or payload.get("source") != "n8n"
    ):
        raise ValueError("The destination must match the current open decision.")
    version = payload.get("expected_revision", 0)
    if type(version) != int or version != current["revision"]:
        raise TicketConflict("This decision has changed. Refresh before dispatching.")
    return target
