import argparse
from collections import defaultdict
from contextlib import closing
import csv
import hashlib
import json
from pathlib import Path
import secrets
import sqlite3
import tempfile

from analytics.report import evidence, outcome
from operations import Operations
from workflow import Store, load_samples

HERE = Path(__file__).resolve().parent


def add_evaluations(db):
    for dataset, report in evidence().items():
        for case in report["rows"]:
            target = case["target"]
            methods = dict(case["methods"])
            if case["previous"]:
                methods[report["baseline"]] = case["previous"]
            for method, result in methods.items():
                db.execute(
                    "INSERT INTO evaluations VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        dataset,
                        case["id"],
                        method,
                        case["group"],
                        target["language"],
                        target["route"],
                        result["route"],
                        target["issue"],
                        result.get("issue"),
                        target["team"],
                        result.get("team"),
                        result.get("language"),
                        outcome(target["route"], result["route"]),
                    ),
                )


def project(source, output, label):
    salt = secrets.token_bytes(16)

    def alias(value):
        if value:
            return hashlib.blake2b(
                str(value).encode(), key=salt, digest_size=12
            ).hexdigest()

    history = defaultdict(list)
    source.execute("BEGIN")
    for key, raw in source.execute(
        "SELECT run_key,event FROM ops_events ORDER BY created_at,event_id"
    ):
        event = json.loads(raw)
        history[key, event["attempt"]].append(event)
    previous = {}
    for key, version, raw in source.execute(
        "SELECT run_key,attempt,result FROM run_attempts ORDER BY run_key,attempt"
    ):
        result = json.loads(raw)
        extraction = result.get("extraction") or {}
        old = previous.get(key, {})
        events = history[key, version]
        transition = next(
            (e for e in events if e["kind"] in ("followup", "reprocess")), None
        )
        draft = result["draft"]
        order = (result.get("order") or {}).get("order_id") or result["ticket"].get(
            "order_id"
        )

        def emit(name, change=None):
            stamp = change["created_at"] if change else result["created_at"]
            event_key = json.dumps((key, version, name, change and change["event_id"]))
            output.execute(
                "INSERT INTO events VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    alias(event_key),
                    label,
                    stamp,
                    name,
                    alias(key),
                    alias(order),
                    extraction.get("language"),
                    extraction.get("category"),
                    result.get("issue_name") if not result["draft"] else None,
                    result["route"],
                    result["owner"],
                    version,
                    result.get("policy_version"),
                    result.get("routing_version"),
                    result.get("model"),
                    change and change.get("action"),
                    old.get("route"),
                    old.get("owner"),
                ),
            )

        if version == 1:
            emit("ticket_created")
            emit("customer_message")
        elif transition and transition["kind"] == "followup":
            emit("customer_message")
            emit("followup_decided")
        if old.get("draft"):
            emit("draft_invalidated")
        if extraction:
            emit("intent_classified")
        if any(c["label"] == "Within return window" for c in result["checks"]):
            emit("policy_evaluated")
        emit("decision_recorded")
        if draft:
            emit("draft_prepared")
        else:
            emit("investigation_requested")
            if result["owner"] and result["owner"] != "Customer support":
                emit("specialist_assigned")
        for event in events:
            if event["kind"] == "ack":
                emit("customer_message", event)
                emit("acknowledgement", event)
            if event["kind"] != "review":
                continue
            update = event["review"]
            if update.get("draft") and update["draft"] != draft:
                emit("draft_edited", event)
                draft = update["draft"]
            emit("operator_action", event)
            action = {
                "approve_draft": "draft_approved",
                "mark_reviewed": "case_reviewed",
                "reopen": "case_reopened",
                "verify_receipt": "case_resolved",
                "hold": "case_held",
                "release": "draft_released",
            }.get(event["action"])
            if action:
                emit(action, event)
        previous[key] = result
    source.rollback()


def simulate(path):
    store = Store(path)
    ops = Operations(store)
    samples = {x["ticket_id"]: x for x in load_samples()}
    for name in ("TRY-001", "TRY-004", "TRY-002"):
        store.process(samples[name])
    store.process(
        dict(
            ticket_id="BOOTS",
            order_id="ORD-1001",
            sender_email="alex@example.com",
            message="Can I return my green boots? They're a size too big.",
        )
    )

    def act(key, revision=0, version=1, **values):
        event = dict(
            mode="demo",
            ticket_id=key,
            expected_attempt=version,
            expected_revision=revision,
            event_id=f"sample-{key}-{version}-{revision}",
            **values,
        )
        if "message" in values:
            ops.follow_up(event)
        else:
            ops.review(event)

    act("BOOTS", message="Actually, the sole has split.")
    act(
        "TRY-001",
        action="approve_draft",
        draft="Please confirm the size and condition of your shoes.",
    )
    act("TRY-001", 1, action="reopen", note="Check the requested size.")
    act("TRY-004", message="It is ORD-1001.")
    act("TRY-004", version=2, message="There is a hole in the shoe.")
    act("TRY-004", version=3, action="mark_reviewed", note="Check warehouse intake.")
    act("TRY-004", 1, version=3, action="verify_receipt")


def write_reports(db, folder):
    for query in sorted((HERE / "queries").glob("*.sql")):
        rows = db.execute(query.read_text())
        with (folder / (query.stem + ".csv")).open(
            "w", newline="", encoding="utf-8"
        ) as out:
            writer = csv.writer(out, lineterminator="\n")
            writer.writerow([x[0] for x in rows.description])
            data = rows.fetchall()
            writer.writerows(data)
        print(query.stem, len(data) if data else "No observations")


def build(folder, source=None, label="local"):
    folder.mkdir(exist_ok=True, parents=True)
    with closing(sqlite3.connect(":memory:")) as db:
        db.executescript((HERE / "schema.sql").read_text())
        add_evaluations(db)
        if source:
            with closing(
                sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)
            ) as source_db:
                project(source_db, db, label)
        db.commit()
        write_reports(db, folder)
        target = folder / "metrics.sqlite"
        if source and source.resolve() == target.resolve():
            raise ValueError("Use a separate output directory")
        with closing(sqlite3.connect(target)) as destination:
            db.backup(destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--demo", action="store_true")
    group.add_argument("--db", type=Path)
    parser.add_argument("--out", type=Path, default=Path("runtime/metrics"))
    args = parser.parse_args()
    if args.demo:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = Path(tmp) / "scripted.db"
            simulate(fixture)
            build(args.out, fixture, "scripted")
    else:
        build(args.out, args.db)
