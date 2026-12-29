import csv
import json
import math
import sqlite3
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, redirect_stdout
from io import StringIO
from pathlib import Path

from analytics.export import build, simulate
from analytics.report import ROOT, evidence, totals
from operations import Operations
from training.examples import samples
from workflow import Store, TicketConflict, process_ticket

BOOT = {
    "ticket_id": "GREEN",
    "sender_email": "alex@example.com",
    "order_id": "ORD-1001",
    "message": "Can I return my green boots? They're a size too big.",
}


class Routing(unittest.TestCase):
    def test_review_and_destination(self):
        for name in ("stress", "contrasts"):
            rows = evidence()[name]["rows"]
            self.assertEqual(len(rows), 32)
            for row in rows:
                with self.subTest(case=row["id"]):
                    result = row["methods"]["classifier"]
                    target = row["target"]
                    self.assertEqual(target["route"], result["route"])
                    if target["team"]:
                        self.assertEqual(target["team"], result["team"])

    def test_frozen_comparison(self):
        findings = evidence()
        self.assertEqual(sum(len(s["rows"]) for s in findings.values()), 444)
        for name, before in (("stress", 24), ("contrasts", 22), ("customer", 57)):
            cases = findings[name]["rows"]
            self.assertEqual(totals(cases, "previous")["matches"], before)
        self.assertEqual(
            totals(findings["stress"]["rows"], "previous")["team_matches"], 15
        )
        self.assertEqual(totals(findings["customer"]["rows"], "previous")["missed"], 13)
        for dataset, expected in (
            ("holdout", (24, 30, 30)),
            ("customer", (71, 78, 75)),
        ):
            rows = findings[dataset]["rows"]
            for method, matched in zip(("rules", "classifier", "qwen"), expected):
                values = totals(rows, method)
                self.assertEqual(values["matches"], matched)
                self.assertEqual(values["missed"], 0)

    def test_preserve_disagreements(self):
        for key, failures in {
            "customer": {"SHOP-007", "SHOP-009"},
            "holdout": {"COLD-08", "COLD-11"},
        }.items():
            rows = evidence()[key]["rows"]
            self.assertEqual(
                {
                    row["id"]
                    for row in rows
                    if row["target"]["route"] != row["methods"]["classifier"]["route"]
                },
                failures,
            )
        rows = evidence()["holdout"]["rows"]
        self.assertEqual(
            {
                row["id"]
                for row in rows
                if row["target"]["route"] != row["methods"]["qwen"]["route"]
            },
            {"COLD-07", "COLD-08"},
        )

    def test_negation_scope(self):
        inputs = [
            ("It's not damaged, just too big.", None),
            ("No damage, just the wrong size.", None),
            ("Their soles haven't split. They're just too wide.", None),
            ("No damage to the bag, however the handle fell off.", "Claims"),
            ("I was not charged twice. The strap snapped.", "Claims"),
            ("There's no damage and I was charged twice.", "Payments"),
            ("No damage to the box but the sole has split.", "Claims"),
            ("No están dañadas, he elegido mal la talla.", None),
            ("No tiene defectos. Me queda estrecho.", None),
            ("No me han cobrado dos veces.", None),
            ("No hay daños, pero me han cobrado dos veces.", "Payments"),
            ("Yo no he hecho este pago.", "Payments"),
            ("La caja está bien, pero se ha roto la suela.", "Claims"),
            ("Se ha soltado la hebilla derecha.", "Claims"),
        ]
        for text, team in inputs:
            with self.subTest(message=text):
                result = process_ticket(
                    dict(BOOT, message=BOOT["message"] + "\n" + text)
                )
                if team:
                    self.assertEqual(result["owner"], team)
                    self.assertIsNone(result["draft"])
                else:
                    self.assertEqual(result["route"], "return_instructions_draft")

    def test_boot_fixture(self):
        result = process_ticket(BOOT)
        order = result["order"]
        self.assertEqual(
            (
                order["total_eur"],
                order["country"],
                order["delivered_at"],
                result["reference_date"],
            ),
            (79, "ES", "2026-10-15", "2026-10-22"),
        )
        self.assertEqual(result["route"], "return_instructions_draft")

    def test_export_shape(self):
        raw = (ROOT / "pages/ai/returns.bin").read_bytes()
        size = int.from_bytes(raw[:4], "little")
        header = json.loads(raw[4 : size + 4])
        params = sum(math.prod(shape) for shape, _ in header["layers"].values())
        self.assertEqual(params, 157111)
        self.assertEqual(params + size + 4, len(raw))
        self.assertEqual(len(raw), 168475)
        self.assertEqual(len(header["words"]), 642)
        self.assertEqual(len(header["features"]), 59)
        self.assertEqual(len(list(samples())), 290)


class Events(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.base = Path(self.directory.name)
        self.store = Store(self.base / "cases.db")
        self.ops = Operations(self.store)
        self.action = dict(
            event_id="approval-one",
            ticket_id="GREEN",
            mode="demo",
            expected_attempt=1,
            expected_revision=0,
            action="approve_draft",
        )

    def test_two_operators(self):
        self.store.process(BOOT)
        barrier = threading.Barrier(2)

        def submit(i):
            barrier.wait(timeout=5)
            try:
                self.ops.review(dict(self.action, event_id=f"parallel-actor-{i}"))
                return "accepted"
            except TicketConflict:
                return "stale"

        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sorted(pool.map(submit, (1, 2))), ["accepted", "stale"])

    def test_hold_survives_a_followup(self):
        self.store.process(BOOT)
        self.ops.review(dict(self.action, action="hold", note="Wait for verification."))
        event = dict(
            ticket_id="GREEN",
            mode="demo",
            expected_attempt=1,
            expected_revision=1,
            event_id="condition-message",
            message="I haven't worn them.",
        )
        result = self.ops.follow_up(event)
        self.assertIsNone(result["draft"])
        self.assertEqual(result["route"], "human_review")
        self.assertTrue(self.ops.follow_up(event)["replayed"])
        with self.assertRaises(TicketConflict):
            self.ops.review(dict(self.action, event_id="old-review-attempt"))

    def export(self, source=None, label="local"):
        dest = self.base / "out"
        with redirect_stdout(StringIO()):
            build(dest, source, label)
        return dest

    def test_scripted_events(self):
        simulate(self.store.path)
        folder = self.export(self.store.path, "scripted")
        with closing(sqlite3.connect(folder / "metrics.sqlite")) as db:
            events = dict(
                db.execute("SELECT event,count(*) FROM events GROUP BY event")
            )
            self.assertEqual(events["customer_message"], 7)
            self.assertEqual(events["ticket_created"], 4)
            self.assertEqual(events["draft_prepared"], 4)
            self.assertEqual(events["draft_approved"], 1)
            self.assertEqual(events["draft_edited"], 1)
            self.assertEqual(events["draft_invalidated"], 3)
            self.assertEqual(events["case_reviewed"], 1)
            self.assertEqual(events["case_resolved"], 1)
            self.assertEqual(events["case_reopened"], 1)
            self.assertEqual(
                db.execute(
                    "SELECT count(*) FROM events WHERE routing_version IS NULL OR policy_version IS NULL"
                ).fetchone()[0],
                0,
            )
            self.assertEqual(
                db.execute("SELECT count(distinct event_id) FROM events").fetchone()[0],
                sum(events.values()),
            )
            dump = "\n".join(db.iterdump())
            for value in (
                "alex@",
                "Please confirm the size",
                "Check warehouse intake",
                "TRY-004",
                "ORD-1001",
                "boots are too",
            ):
                self.assertNotIn(value, dump)
        with (folder / "07_draft_decisions.csv").open() as file:
            drafts = next(csv.DictReader(file))
            self.assertEqual(drafts["invalidated"], "3")
            self.assertEqual(drafts["drafts"], "4")
        self.assertEqual(len(list(folder.glob("*.csv"))), 10)
        self.assertEqual(
            len((folder / "08_time_to_receipt.csv").read_text().splitlines()), 1
        )

    def test_acknowledgement_does_not_invalidate(self):
        self.store.process(BOOT)
        self.ops.review(self.action)
        event = dict(
            ticket_id="GREEN",
            mode="demo",
            expected_attempt=1,
            expected_revision=1,
            event_id="thanks-only",
            message="Gracias por tu ayuda!",
        )
        self.ops.follow_up(event)
        self.ops.follow_up(event)
        folder = self.export(self.store.path)
        with closing(sqlite3.connect(folder / "metrics.sqlite")) as db:
            events = dict(
                db.execute("SELECT event,count(*) FROM events GROUP BY event")
            )
            self.assertEqual(events["customer_message"], 2)
            self.assertEqual(events["acknowledgement"], 1)
            self.assertNotIn("draft_invalidated", events)
            self.assertNotIn("case_resolved", events)
            self.assertNotIn("followup_decided", events)

    def test_empty_metrics(self):
        folder = self.export()
        for path in folder.glob("*.csv"):
            with path.open() as f:
                rows = list(csv.DictReader(f))
            if int(path.name[:2]) <= 5:
                self.assertTrue(rows)
            else:
                self.assertEqual(rows, [])
