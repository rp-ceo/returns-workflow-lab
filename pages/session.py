import json
from pathlib import Path

from operations import Operations
from workflow import Store, TicketConflict, load_tickets


def open_session():
    store = Store(Path("inbox.db"))
    return store, Operations(store)


def handle(path, body, store, ops):
    if path == "/api/state":
        return ops.list_runs()
    if body.get("mode") != "demo":
        raise ValueError("Only offline classification is available here.")
    if path == "/api/process":
        return ops.decorate(store.process(body["ticket"], "demo"))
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
