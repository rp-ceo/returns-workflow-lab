import json
from pathlib import Path

from drafts import return_details
from handoff import import_chat
from operations import Operations
from workflow import Store, TicketConflict, load_tickets, process_ticket


def open_session():
    store = Store(Path("inbox.db"))
    return store, Operations(store)


def handle(path, body, store, ops):
    if path == "/api/state":
        return ops.page()
    if path == "/api/queue":
        return ops.page(body)
    if path == "/api/preview":
        return ops.preview(body.get("limit"))
    if body.get("mode") != "demo":
        raise ValueError("Only offline classification is available here.")
    if path == "/api/import-chat":
        return import_chat(store, body)
    if path == "/api/check-ticket":
        result = process_ticket(body.get("ticket"))
        if result["route"] == "return_instructions_draft":
            item, condition = return_details(result["ticket"]["message"])
            result["details"] = {"item": item, "condition": condition}
        return result
    if path == "/api/case":
        return ops.get(body)
    if path == "/api/followup":
        return ops.decorate(ops.follow_up(body))
    if path == "/api/process":
        return ops.decorate(store.process(body.get("ticket"), "demo"))
    if path == "/api/demo":
        return {"results": [store.process(t, "demo") for t in load_tickets()]}
    if path == "/api/review":
        return ops.review(body)
    if path == "/api/reprocess":
        return ops.reprocess(body)
    raise ValueError("Unknown request.")


def dispatch(path, data):
    try:
        result = handle(path, json.loads(data), store, ops)
        return json.dumps({"result": result})
    except TicketConflict as error:
        return json.dumps({"error": str(error), "status": 409})
    except ValueError as error:
        return json.dumps({"error": str(error), "status": 400})


store, ops = open_session()
