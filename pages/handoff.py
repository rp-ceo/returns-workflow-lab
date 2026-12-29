from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3
import tempfile

from operations import Operations
from workflow import Store, TicketConflict, clean_ticket


def replay(store, ticket, replies):
    ops = Operations(store)
    prefix = hashlib.sha256(ticket["ticket_id"].encode()).hexdigest()
    result = store.process(ticket)
    for index, message in enumerate(replies, 1):
        result = ops.follow_up(
            {
                "mode": "demo",
                "ticket_id": ticket["ticket_id"],
                "expected_revision": 0,
                "expected_attempt": result["attempt"],
                "event_id": "transfer-" + prefix + "-" + str(index),
                "message": message,
            }
        )
    return ops.decorate(result)


def import_chat(store, body):
    ticket = clean_ticket(body.get("ticket"))
    replies = body.get("replies")
    if not isinstance(replies, list) or len(replies) > 40:
        raise ValueError("Transfer up to 40 replies in one chat.")
    if any(not isinstance(text, str) or not text.strip() for text in replies):
        raise ValueError("Each reply must contain text.")
    if len("\n".join([ticket["message"], *replies])) > 4000:
        raise ValueError("The conversation exceeds 4,000 characters.")
    key = "demo:" + ticket["ticket_id"]
    digest = hashlib.sha256(
        json.dumps([ticket, replies], sort_keys=True).encode()
    ).hexdigest()
    with tempfile.TemporaryDirectory() as folder:
        with closing(sqlite3.connect(store.path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            db.execute(
                "CREATE TABLE IF NOT EXISTS chat_imports (run_key TEXT PRIMARY KEY, digest TEXT NOT NULL)"
            )
            prior = db.execute(
                "SELECT digest FROM chat_imports WHERE run_key=?", (key,)
            ).fetchone()
            if prior:
                if prior[0] != digest:
                    raise TicketConflict(
                        "This chat was transferred with different content."
                    )
            else:
                staged = Store(Path(folder) / "thread.db")
                result = replay(staged, ticket, replies)
                db.execute("ATTACH DATABASE ? AS incoming", (str(staged.path),))
                try:
                    db.execute("INSERT INTO chat_imports VALUES (?,?)", (key, digest))
                    for table in ("runs", "run_attempts", "ops_events", "inbox"):
                        db.execute(
                            f"INSERT INTO main.{table} SELECT * FROM incoming.{table}"
                        )
                except sqlite3.IntegrityError:
                    raise TicketConflict(
                        "The inbox already contains this ticket or event."
                    ) from None
    if prior:
        saved = Operations(store).get(dict(mode="demo", ticket_id=ticket["ticket_id"]))
        return dict(saved, replayed=True)
    return result
