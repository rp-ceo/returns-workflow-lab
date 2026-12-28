from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

from helpers import sample
from operations import Operations
from workflow import Store, TicketConflict, load_samples


class DeskTests(unittest.TestCase):
    def setUp(self):
        context = tempfile.TemporaryDirectory()
        self.addCleanup(context.cleanup)
        self.store = Store(Path(context.name) / "desk.db")
        self.ops = Operations(self.store)

    def current(self):
        return self.ops.get({"mode": "demo", "ticket_id": self.ticket["ticket_id"]})

    def event(self, **action):
        case = self.current()
        return dict(
            mode="demo",
            ticket_id=case["ticket_id"],
            event_id=uuid4().hex,
            expected_revision=case["review"]["revision"],
            expected_attempt=case["attempt"],
            **action,
        )

    def review(self, action, note="", **fields):
        return self.ops.review(self.event(action=action, note=note, **fields))


class InboxTests(DeskTests):
    def seed(self, n=150):
        for i in range(n):
            base = sample("DEMO-005" if i % 3 == 0 else "DEMO-001")
            self.store.process(dict(base, ticket_id=f"T-{i:03d}"))

    def test_every_page(self):
        self.seed()
        seen = set()
        for offset in range(0, 150, 25):
            result = self.ops.page({"offset": offset})
            self.assertEqual(result["page"]["total"], 150)
            self.assertEqual(
                result["page"]["counts"], {"draft_ready": 100, "needs_review": 50}
            )
            self.assertEqual(len(result["runs"]), 25)
            seen.update(r["ticket_id"] for r in result["runs"])
        self.assertEqual(len(seen), 150)
        self.assertEqual(
            self.ops.page({"status": "needs_review"})["page"]["matched"], 50
        )
        self.assertEqual(self.ops.page({"search": "T-000"})["page"]["matched"], 1)
        self.assertEqual(
            self.ops.page({"issue": "High order value"})["page"]["matched"], 50
        )
        self.assertEqual(
            self.ops.page({"sort": "oldest"})["runs"][0]["ticket_id"], "T-000"
        )

    def test_replay_outside_first_page(self):
        self.seed(62)
        replay = self.store.process(dict(sample("DEMO-005"), ticket_id="T-000"))
        self.assertTrue(replay["replayed"])
        record = self.ops.get({"mode": "demo", "ticket_id": "T-000"})
        page = self.ops.page({"focus": "demo:T-000"})
        self.assertEqual(page["page"]["offset"], 50)
        self.assertIn(record["ticket_id"], {r["ticket_id"] for r in page["runs"]})

    def test_original_reference_is_searchable(self):
        ticket = dict(
            ticket_id="T-REF",
            order_id="ORD-1001",
            sender_email="alex@example.com",
            message="My lamp is damaged.",
        )
        self.store.process(ticket)
        result = self.ops.page({"search": "ord-1001"})
        self.assertEqual(result["runs"][0]["ticket_id"], "T-REF")
        self.assertIsNone(result["runs"][0]["order"])

    def test_full_threshold_preview(self):
        for ticket in load_samples()[:15]:
            self.store.process(ticket)
        for amount, expected in [
            (0, 6),
            (78.99, 5),
            (79, 3),
            (150, 3),
            (298.99, 3),
            (299, 2),
        ]:
            preview = self.ops.preview(amount)
            self.assertEqual(
                (preview["assessed"], preview["before"], preview["after"]),
                (6, 3, expected),
            )
        self.ticket = sample("DEMO-005")
        self.review("mark_reviewed", "Policy checked.")
        self.ticket = sample("DEMO-001")
        self.review("hold", "Investigate contact details.")
        for i in range(70):
            self.store.process(dict(self.ticket, ticket_id=f"R{i}"))
        preview = self.ops.preview(299)
        self.assertEqual(
            (preview["assessed"], preview["before"], preview["after"]), (76, 3, 2)
        )
        self.assertEqual(preview["examples"][0]["key"], "demo:DEMO-005")
        for bad in ("", None, -1, 0.001, True, 1e15, float("inf")):
            with self.assertRaises(ValueError):
                self.ops.preview(bad)

    def test_distinct_order_values(self):
        self.seed(153)
        result = self.ops.preview(299)
        self.assertEqual(result["assessed"], 153)
        self.assertEqual(result["orders"], 2)
        self.assertEqual(result["changed"], 51)
        self.assertEqual(len(result["examples"]), 25)
        self.assertEqual(result["affected"], 1)
        self.assertEqual(result["value"], 299)
        self.assertEqual(result["markets"], ["DE"])
        result = self.ops.preview(150)
        self.assertEqual(result["value"], 0)
        self.assertEqual(result["affected"], 0)

    def test_filters(self):
        for query in (
            {"offset": -1},
            {"offset": True},
            {"sort": "unknown"},
            {"search": []},
            {"status": "unknown"},
        ):
            with self.assertRaises(ValueError):
                self.ops.page(query)

    def test_batched_reads(self):
        self.seed()
        connect = sqlite3.connect
        sql = []

        def measure(*args, **options):
            connection = connect(*args, **options)
            connection.set_trace_callback(sql.append)
            return connection

        for load, limit in ((self.ops.list_runs, 3), (self.ops.page, 7)):
            sql.clear()
            with patch("sqlite3.connect", side_effect=measure) as count:
                load()
                self.assertEqual(count.call_count, 1)
            self.assertLessEqual(sum(q.startswith("SELECT") for q in sql), limit)
        with closing(connect(self.store.path)) as db:
            plan = list(
                db.execute(
                    "EXPLAIN QUERY PLAN SELECT event FROM ops_events WHERE run_key=? ORDER BY created_at,event_id",
                    ("demo:old",),
                )
            )
            self.assertIn("events_by_case", str(plan))

    def test_rebuild_index(self):
        self.seed(3)
        self.ticket = dict(sample("DEMO-005"), ticket_id="T-000")
        self.review("mark_reviewed", "A colleague checked the charge.")
        with closing(sqlite3.connect(self.store.path)) as db, db:
            db.execute("DROP TABLE inbox")
        ops = Operations(Store(self.store.path))
        page = ops.page({"search": "colleague", "status": "done"})
        self.assertEqual(page["page"]["total"], 3)
        self.assertEqual(page["page"]["matched"], 1)


class ReviewTests(DeskTests):
    def setUp(self):
        super().setUp()
        self.ticket = sample("DEMO-001")
        self.store.process(self.ticket)

    def test_hold_blocks_approval_and_queue(self):
        initial = self.event(source="n8n", destination="draft_approval")
        self.ops.dispatch(initial)
        self.assertEqual(self.ops.handoffs()[0]["destination"], "draft_approval")
        self.review("hold", "Awaiting the item photo.")
        self.assertEqual(self.ops.handoffs(), [])
        self.assertIsNone(self.current()["dispatch"])
        self.assertEqual(self.current()["destination"], "exceptions")
        with self.assertRaises(ValueError):
            self.review("approve_draft")
        with self.assertRaises(ValueError):
            self.ops.dispatch(self.event(source="n8n", destination="draft_approval"))
        self.ops.dispatch(self.event(source="n8n", destination="exceptions"))
        self.review("release", "Photo checked.")
        with self.assertRaises(TicketConflict):
            self.ops.dispatch(dict(initial, event_id=uuid4().hex))
        self.review("approve_draft")
        self.assertIsNone(self.current()["destination"])

    def test_duplicate_click_and_reopen(self):
        self.review("approve_draft")
        with self.assertRaises(ValueError):
            self.review("approve_draft")
        with self.assertRaises(ValueError):
            self.review("reopen")
        self.assertEqual(self.current()["review"]["revision"], 1)
        self.review("reopen", "Check new details.")
        self.review("approve_draft", draft="Reviewed with the customer.")
        self.assertEqual(self.current()["review"]["revision"], 3)

    def test_bad_drafts(self):
        for bad in (True, 32, {}, [], ["draft"], "a" * 4001):
            for action in ["approve_draft", "hold"]:
                with self.assertRaises(ValueError):
                    self.review(action, "Reviewing.", draft=bad)
        self.assertEqual(self.current()["review"]["revision"], 0)

    def test_old_approval_after_new_message(self):
        request = self.event(action="approve_draft")
        reply = self.event(message="The zipper has come off.")
        self.ops.follow_up(reply)
        self.assertTrue(self.ops.follow_up(reply)["replayed"])
        with self.assertRaises(TicketConflict):
            self.ops.follow_up(dict(reply, message="New problem"))
        with self.assertRaises(TicketConflict):
            self.ops.review(request)
        result = self.current()
        self.assertEqual(len(result["messages"]), 2)
        self.assertEqual(result["attempt"], 2)
        self.assertIsNone(result["draft"])
        self.assertEqual(result["owner"], "Claims")
        self.assertEqual(result["attempts"][0]["route"], "return_instructions_draft")

    def test_no_implicit_release(self):
        self.review("hold", "Check condition.")
        for text in ("It is blue.", "I can send a photo."):
            self.ops.follow_up(self.event(message=text))
            self.assertIsNone(self.current()["draft"])
            self.assertEqual(self.current()["destination"], "exceptions")

    def test_only_the_shopper_text_can_change(self):
        for changes in (
            {"sender_email": "pat@example.com"},
            {"order_id": "ORD-1004"},
            {"expected_attempt": False},
            {"message": " "},
            {"message": "A" * 4000},
        ):
            payload = self.event(message="Here is the number.")
            with self.assertRaises(ValueError):
                self.ops.follow_up(dict(payload, **changes))
        self.assertEqual(self.current()["attempt"], 1)

    def test_thanks_do_not_reopen_an_approval(self):
        self.review("approve_draft")
        for text in ("Thanks so much!", "¡Muchas gracias!", "Great, thank you."):
            payload = self.event(message=text)

            def unexpected(_):
                self.fail("Simple acknowledgement must not run extraction")

            result = self.ops.follow_up(payload, extractor=unexpected)
            self.assertTrue(result["acknowledged"])
            self.assertTrue(self.ops.follow_up(payload)["replayed"])
        saved = self.current()
        self.assertEqual(saved["review"]["state"], "approved")
        self.assertEqual(saved["attempt"], 1)
        self.assertEqual(sum(e["kind"] == "ack" for e in saved["activity"]), 3)
        self.ops.follow_up(self.event(message="Thanks, but my bank charged me twice."))
        self.assertEqual(self.current()["destination"], "exceptions")
        self.assertEqual(self.current()["owner"], "Payments")

    def test_hold_needs_a_new_note(self):
        self.review("hold", "Awaiting a photograph.")
        with self.assertRaises(ValueError):
            self.review("release", "Awaiting a photograph.")
        with self.assertRaises(ValueError):
            self.review("mark_reviewed", "Photo arrived.")
        self.assertEqual(self.current()["destination"], "exceptions")

    def test_receipt_is_tied_to_the_shoe_order(self):
        self.ticket = dict(
            load_samples()[-1], message="The phone is broken. My order is ORD-1001."
        )
        self.store.process(self.ticket)
        self.review("mark_reviewed", "Check return status.")
        with self.assertRaises(ValueError):
            self.review("verify_receipt")

    def test_receipt_requires_a_matching_case(self):
        self.ops.follow_up(self.event(message="The shoes arrived broken."))
        self.review("mark_reviewed", "Shoes sent for inspection.")
        with self.assertRaises(ValueError):
            self.review("verify_receipt")
        self.assertEqual(self.current()["review"]["state"], "reviewed")

    def test_return_with_new_information(self):
        self.ticket = load_samples()[-1]
        result = self.store.process(self.ticket)
        self.assertEqual(result["route"], "order_reference_request_draft")
        result = self.ops.follow_up(self.event(message="It is ORD-1001."))
        self.assertEqual(result["route"], "return_instructions_draft")
        self.review("approve_draft")
        result = self.ops.follow_up(self.event(message="There is a hole in the shoe."))
        self.assertEqual(result["issue_name"], "Damaged item")
        self.assertIsNone(result["draft"])
        with self.assertRaises(ValueError):
            self.review("verify_receipt")
        self.review("mark_reviewed", "Claims checked the photo.")
        self.review("verify_receipt")
        case = self.current()
        self.assertEqual(case["review"]["receipt"]["order_id"], "ORD-1001")
        self.assertEqual(case["review"]["state"], "resolved")
        self.assertEqual(case["actions_executed"], [])
        self.assertIsNone(case["destination"])
        self.assertEqual(len(case["attempts"]), 3)
        self.assertEqual(self.store.process(self.ticket)["attempt"], 3)

    def test_a_new_risk_blocks_receipt(self):
        self.ticket = load_samples()[-1]
        self.store.process(self.ticket)
        self.ops.follow_up(
            self.event(
                message="ORD-1001. They are damaged and the bank debited me twice."
            )
        )
        self.review("mark_reviewed", "Asked both teams.")
        with self.assertRaises(ValueError):
            self.review("verify_receipt")
