import json
import math
import sqlite3
from contextlib import closing

from signals import fold

PAGE_SIZE = 25
SORTS = {
    "recent": "q.updated DESC",
    "oldest": "q.updated ASC",
    "priority": "q.priority ASC, q.updated ASC",
    "value": "q.amount DESC, q.updated DESC",
}
CHECKS = {
    "Within value threshold": ("value", "High order value"),
    "Customer email matches": ("identity", "Email mismatch"),
    "Within return window": ("window", "Outside return window"),
    "Order exists": ("lookup", "Unknown order"),
    "Delivered order": ("delivery", "Awaiting delivery"),
    "Supported country": ("country", "Unsupported country"),
    "One consistent order reference": ("reference", "Conflicting orders"),
    "Intent confidence": ("intent", "Unclear request"),
    "Instruction override check": ("override", "Policy override attempt"),
}
TITLES = {
    "return_instructions_draft": "Return request",
    "tracking_update_draft": "Delivery question",
    "order_reference_request_draft": "Missing order reference",
}


def issue_for(run):
    if run.get("processing_error"):
        return "Processing failure"
    if run.get("issue"):
        return run["issue"]
    for check in run["checks"]:
        if not check["passed"]:
            return CHECKS.get(check["label"], ("", check["label"]))[1]
    if run["route"] in TITLES:
        return TITLES[run["route"]]
    category = (run.get("extraction") or {}).get("category")
    return {"damaged_item": "Damaged item", "payment_problem": "Payment issue"}.get(
        category, "Manual review"
    )


def status(run, events):
    current = {
        "state": "needs_review" if run["route"] == "human_review" else "draft_ready",
        "revision": 0,
        "note": "",
        "draft": run["draft"],
    }
    receipt = None
    for event in events:
        if event.get("attempt", 1) != run.get("attempt", 1):
            continue
        if event["kind"] == "review":
            current = event["review"]
            receipt = None
        elif event["kind"] == "dispatch":
            receipt = event
    return current, receipt


def initialize(db):
    db.execute(
        (
            "CREATE TABLE IF NOT EXISTS ops_events (event_id TEXT PRIMARY KEY,run_key TEXT "
            "NOT NULL,payload_hash TEXT NOT NULL,event TEXT NOT NULL,created_at TEXT NOT NULL)"
        )
    )
    db.execute(
        "CREATE INDEX IF NOT EXISTS events_by_case ON ops_events(run_key,created_at,event_id)"
    )
    db.execute(
        (
            "CREATE TABLE IF NOT EXISTS handoffs (run_key TEXT PRIMARY KEY, created_at TEXT "
            "NOT NULL, receipt TEXT NOT NULL)"
        )
    )
    db.execute(
        "CREATE INDEX IF NOT EXISTS handoff_time ON handoffs(created_at DESC,run_key)"
    )
    db.execute(
        """CREATE TABLE IF NOT EXISTS inbox (
        run_key TEXT PRIMARY KEY, updated TEXT NOT NULL, state TEXT NOT NULL,
        issue TEXT NOT NULL, priority INTEGER NOT NULL, words TEXT NOT NULL,
        amount REAL, assessed INTEGER NOT NULL, blocked INTEGER NOT NULL,
        intake_review INTEGER NOT NULL, order_ref TEXT, market TEXT)"""
    )
    if "order_ref" not in {
        column[1] for column in db.execute("PRAGMA table_info(inbox)")
    }:
        db.execute("ALTER TABLE inbox ADD COLUMN order_ref TEXT")
        db.execute("ALTER TABLE inbox ADD COLUMN market TEXT")
        db.execute("DELETE FROM inbox")
    db.execute("CREATE INDEX IF NOT EXISTS inbox_time ON inbox(updated DESC,run_key)")
    db.execute("CREATE INDEX IF NOT EXISTS inbox_status ON inbox(state,updated DESC)")
    missing = db.execute(
        (
            "SELECT r.run_key,r.result FROM runs r LEFT JOIN inbox q USING(run_key) WHERE "
            "q.run_key IS NULL"
        )
    ).fetchall()
    if missing:
        history = {}
        for key, event in db.execute(
            "SELECT run_key,event FROM ops_events ORDER BY run_key,created_at,event_id"
        ):
            history.setdefault(key, []).append(json.loads(event))
        for key, raw in missing:
            index_run(db, key, json.loads(raw), history.get(key, []))


def index_run(db, key, run, events=()):
    review, receipt = status(run, events)
    if receipt:
        summary = {
            field: receipt[field]
            for field in ("ticket_id", "destination", "created_at")
        }
        db.execute(
            "INSERT OR REPLACE INTO handoffs VALUES (?,?,?)",
            (key, receipt["created_at"], json.dumps(summary)),
        )
    else:
        db.execute("DELETE FROM handoffs WHERE run_key=?", (key,))
    ticket = run["ticket"]
    order = run.get("order") or {}
    issue = issue_for(run)
    terms = [
        ticket["ticket_id"],
        ticket["message"],
        ticket["sender_email"],
        ticket.get("order_id"),
        order.get("order_id"),
        (run.get("extraction") or {}).get("order_id"),
        issue,
        run["reason"],
        run.get("owner"),
        review.get("note"),
    ]
    terms.extend(turn["text"] for turn in run.get("messages", []))
    search = fold(" ".join(t for t in terms if t))
    checks = {
        c.get("code") or CHECKS.get(c["label"], (c["label"],))[0]: c["passed"]
        for c in run["checks"]
    }
    assessed = "value" in checks
    other = any(not passed for label, passed in checks.items() if label != "value")
    priority = {"needs_review": 1, "draft_ready": 2}.get(review["state"], 3)
    if priority == 1 and issue == "Product safety":
        priority = 0
    db.execute(
        "INSERT OR REPLACE INTO inbox VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            key,
            run["created_at"],
            review["state"],
            issue,
            priority,
            search,
            order.get("total_eur"),
            assessed,
            other,
            run["route"] == "human_review",
            order.get("order_id"),
            order.get("country"),
        ),
    )


def select_page(db, filters):
    q = filters.get("search", "")
    issue = filters.get("issue", "")
    state = filters.get("status", "all")
    sort = filters.get("sort", "recent")
    offset = filters.get("offset", 0)
    focus = filters.get("focus", "")
    if not all(
        isinstance(s, str) and len(s) <= 1000 for s in (q, issue, state, sort, focus)
    ):
        raise ValueError("Invalid queue filters.")
    if type(offset) != int or not 0 <= offset <= 1000000000 or sort not in SORTS:
        raise ValueError("Invalid queue page.")
    where = ["1=1"]
    args = []
    if q.strip():
        where.append("instr(q.words,?)>0")
        args.append(fold(q.strip()))
    if issue:
        where.append("q.issue=?")
        args.append(issue)
    if state == "done":
        where.append("q.state IN ('approved','reviewed','resolved')")
    elif state in ("draft_ready", "needs_review"):
        where.append("q.state=?")
        args.append(state)
    elif state != "all":
        raise ValueError("Unknown status filter.")
    conditions = " FROM inbox q WHERE " + " AND ".join(where)
    order = SORTS[sort] + ",q.run_key ASC"
    counts = dict(db.execute("SELECT state,count(*) FROM inbox GROUP BY state"))
    total = sum(counts.values())
    matched = db.execute("SELECT count(*)" + conditions, args).fetchone()[0]
    if focus:
        rank = db.execute(
            "SELECT pos FROM (SELECT q.run_key,row_number() OVER (ORDER BY "
            + order
            + ") AS pos"
            + conditions
            + ") WHERE run_key=?",
            args + [focus],
        ).fetchone()
        if rank:
            offset = (rank[0] - 1) // PAGE_SIZE * PAGE_SIZE
    if offset >= matched:
        offset = max(0, (matched - 1) // PAGE_SIZE * PAGE_SIZE)
    page = {
        "total": total,
        "counts": counts,
        "matched": matched,
        "offset": offset,
        "size": PAGE_SIZE,
        "issues": [
            r[0] for r in db.execute("SELECT DISTINCT issue FROM inbox ORDER BY issue")
        ],
    }
    keys = [
        r[0]
        for r in db.execute(
            "SELECT q.run_key"
            + conditions
            + " ORDER BY "
            + order
            + " LIMIT ? OFFSET ?",
            args + [PAGE_SIZE, offset],
        )
    ]
    return keys, page


def preview(path, limit):
    if (
        type(limit) not in (int, float)
        or not 0 <= limit <= 100000000
        or not math.isfinite(limit)
        or abs(round(limit, 2) - limit) > 1e-9
    ):
        raise ValueError("Use a non-negative euro amount with up to two decimals.")
    with closing(sqlite3.connect(path)) as db:
        db.execute("BEGIN")
        fields = (
            "SELECT run_key,order_ref,market,amount,intake_review,(blocked OR amount>?) AS "
            "proposed FROM inbox WHERE assessed=1"
        )
        n, before, after, changes, orders = db.execute(
            (
                "SELECT "
                "count(*),sum(intake_review),sum(proposed),"
                "sum(proposed<>intake_review),count(DISTINCT order_ref) FROM ("
            )
            + fields
            + ")",
            (limit,),
        ).fetchone()
        rows = db.execute(
            "SELECT run_key,amount,intake_review,proposed FROM ("
            + fields
            + ") WHERE intake_review<>proposed ORDER BY run_key LIMIT 25",
            (limit,),
        ).fetchall()
        markets = db.execute(
            (
                "SELECT market,count(*),sum(price) FROM (SELECT "
                "order_ref,market,max(round(amount*100)) AS price FROM ("
            )
            + fields
            + (
                ") WHERE intake_review<>proposed GROUP BY order_ref,market) GROUP BY market "
                "ORDER BY market"
            ),
            (limit,),
        ).fetchall()
    return {
        "assessed": n,
        "before": before or 0,
        "after": after or 0,
        "changed": changes or 0,
        "orders": orders,
        "affected": sum(m[1] for m in markets),
        "value": sum(m[2] for m in markets) / 100,
        "markets": [m[0] for m in markets],
        "examples": [{"key": k, "amount": v, "review": bool(h)} for k, v, _, h in rows],
    }
