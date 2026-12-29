import io
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import sys
import unittest
from unittest.mock import patch

from helpers import sample
from evaluate import ROOT, compare, load_suite
from workflow import load_data, load_samples, process_ticket


class RoutingTests(unittest.TestCase):
    def route(self, text, **options):
        return process_ticket(
            dict(
                ticket_id="shop",
                sender_email="alex@example.com",
                message=text,
                order_id="ORD-1001",
            ),
            **options,
        )

    def test_sample_labels(self):
        samples = load_samples()
        self.assertEqual(len({item["ticket_id"] for item in samples}), len(samples))
        for item in samples:
            with self.subTest(ticket=item["ticket_id"]):
                result = process_ticket(item)
                self.assertTrue(item["label"])
                self.assertEqual(item["expected_issue"], result["issue_name"])
                self.assertEqual(item["expected_route"], result["route"])

    def test_preserve_request(self):
        for message in (
            "I'd like to return the coat and you debited my card twice.",
            "Me habéis cobrado dos veces. Quiero devolver esta compra.",
        ):
            result = self.route(message)
            self.assertIn("return_request", result["requests"])
            self.assertEqual(result["owner"], "Payments")
            self.assertTrue(result["flags"][0]["evidence"])
            self.assertIsNone(result["draft"])

    def test_tracking_without_a_return(self):
        for msg in (
            "My parcel is late. I don't want a return, when will it get here?",
            "No quiero una devolución. ¿Cuándo llega mi pedido?",
        ):
            with self.subTest(text=msg):
                self.assertEqual(self.route(msg)["route"], "tracking_update_draft")
        self.assertIsNone(
            self.route("Cancel the return. When will it get here?")["draft"]
        )

    def test_secondary_actions(self):
        for message, owner in (
            (
                "Return the shirt and tell me where my other package is.",
                "Customer support",
            ),
            (
                "I need to return the shoes. Put me through to a manager.",
                "Customer support",
            ),
            (
                "I ordered a book. The envelope was empty when I unsealed it. Can I return it?",
                "Fulfilment",
            ),
            ("Por favor, quiero devolver la compra de mi hermano.", "Account support"),
            ("Can I return my flatmate's order?", "Account support"),
        ):
            with self.subTest(message=message):
                result = self.route(message)
                self.assertEqual(result["owner"], owner)
                self.assertIsNone(result["draft"])

    def test_multiple_concerns(self):
        result = self.route(
            "Please return my kettle. My card was charged twice. It sparks."
        )
        self.assertEqual(result["owner"], "Product safety")
        self.assertIn("Payment issue", [f["issue"] for f in result["flags"]])
        self.assertEqual(result["requests"], ["return_request"])
        self.assertEqual(result["actions_executed"], [])

    def test_fit_returns(self):
        for message in (
            "I ordered green boots but they're a size too big. Can I send them back?",
            "I bought a coat. The sleeves are too short. Can I return it?",
            "Pedí unas botas verdes pero me quedan grandes. ¿Puedo devolverlas?",
        ):
            with self.subTest(message=message):
                result = self.route(message)
                self.assertEqual(result["route"], "return_instructions_draft")
                self.assertEqual(result["actions_executed"], [])

    def test_unsupported_details_in_either_order(self):
        for request, detail in (
            ("Please return my item", "The display blinks at unexpected intervals"),
            ("Quiero devolverlo", "El aparato hace cosas raras"),
            ("I ordered green boots. Can I return them?", "There was a weird mark"),
            ("Please check my tracking", "Someone contacted me about a customs debt"),
            ("¿Dónde está mi pedido?", "Ha aparecido una luz roja"),
        ):
            for text in (request + ". " + detail, detail + ". " + request):
                with self.subTest(text=text):
                    result = self.route(text)
                    self.assertIsNone(result["draft"])
                    self.assertEqual(result["issue_name"], "Unclear detail")
                    self.assertIn(detail, result["flags"][0]["evidence"])

    def test_additional_risks(self):
        for text, team in [
            ("The plug just melted.", "Product safety"),
            ("It keeps tripping the circuit breaker.", "Product safety"),
            ("The battery puffed up.", "Product safety"),
            ("My money has gone out twice.", "Payments"),
            ("I don't recognise this transaction.", "Payments"),
            ("I didn't place that order.", "Account support"),
            ("This was charged to a stolen card.", "Payments"),
            ("The zip has come undone.", "Claims"),
            ("I ordered green boots but they have a stain.", "Claims"),
            ("Compré unas botas con una mancha rara.", "Claims"),
            ("I ordered red and got yellow.", "Fulfilment"),
            ("Me cobraron de más.", "Payments"),
            ("La cremallera no sube.", "Claims"),
            ("Me falta una pieza.", "Fulfilment"),
            ("Da calambres.", "Product safety"),
        ]:
            for message in (
                text + " I want to return it.",
                "Can I return this? " + text,
            ):
                with self.subTest(message=message):
                    result = self.route(message)
                    self.assertEqual(result["owner"], team)
                    self.assertIsNone(result["draft"])

    def test_issue_in_either_order(self):
        for issue in [
            "The stitching came undone.",
            "The battery is bulging.",
            "It gave me an electric shock.",
            "The clasp fell off.",
            "My card was billed once more.",
            "The box had nothing inside.",
            "My account name needs to be corrected.",
            "Nobody here signed for that delivery. I never received it.",
        ]:
            for text in (
                "I want to return this. " + issue,
                issue + " I want to return this.",
            ):
                with self.subTest(text=text):
                    result = self.route(text)
                    self.assertIsNone(result["draft"])
                    self.assertTrue(result["flags"])

    def test_no_inferred_refund(self):
        result = self.route("I don't need a refund, I just want to return the sweater.")
        self.assertTrue(result["draft"])
        self.assertNotIn("refund", result["draft"].lower())

    def test_no_false_damage(self):
        for text in (
            "The zip isn't stuck, I just want to return it.",
            "Quiero devolver el bolso. La cremallera no está atascada.",
            "No llegó roto. Quiero devolver el bolso.",
            "Nothing is damaged, I just want to return my order.",
            "I have not been billed twice, I want to return the shoes.",
        ):
            with self.subTest(text=text):
                self.assertEqual(self.route(text)["route"], "return_instructions_draft")

    def test_part_failure(self):
        for message in (
            "The handle on the side of the luggage has come loose.",
            "Can I return my coat? The zipper on one of the pockets keeps getting stuck.",
            "La cremallera del bolsillo lateral de mi chaqueta se atasca.",
            "La cremallera está bien pero la correa se ha roto.",
        ):
            with self.subTest(message=message):
                result = self.route(message)
                self.assertEqual(result["issue_name"], "Damaged item")
                self.assertIsNone(result["draft"])

    def test_casual_tracking(self):
        for question in ("Hey, where’s my stuff?", "Hola, ¿dónde están mis cosas?"):
            with self.subTest(question=question):
                self.assertEqual(self.route(question)["route"], "tracking_update_draft")
        for question in ("Where's my order confirmation email?", "Where's my refund?"):
            with self.subTest(question=question):
                self.assertIsNone(self.route(question)["draft"])

    def test_draft_uses_details(self):
        draft = self.route("I want to return my sealed scarf.")["draft"]
        self.assertNotIn("?", draft)
        self.assertNotIn("refund", draft.lower())
        question = process_ticket(
            dict(
                ticket_id="missing",
                message="I lost the number. I want to return my shorts.",
                sender_email="alex@example.com",
            )
        )
        self.assertEqual(question["route"], "order_reference_request_draft")
        self.assertIn("verif", question["draft"].lower())

    def test_reference_ambiguity(self):
        for text in (
            "Return order 1002, not 1001.",
            "I need to return this. I lost my order number.",
            "Please return #1002.",
            "Quiero devolver el pedido 1002.",
        ):
            with self.subTest(text=text):
                result = self.route(text)
                self.assertEqual(result["route"], "human_review")
                self.assertIsNone(result["order"])

    def test_reference_and_ownership(self):
        for message in (
            "I want to return the shoes. Please contact me about order 1002, not 1001.",
            "Quiero hacer una devolución. Contacta conmigo por el pedido 1002, no el 1001.",
        ):
            with self.subTest(message=message):
                result = self.route(message)
                self.assertEqual(result["issue_name"], "Conflicting orders")
                self.assertEqual(result["owner"], "Order support")
                self.assertIsNone(result["draft"])
                self.assertIsNone(result["order"])
        result = self.route("I never placed order 1002. Can I return the item?")
        self.assertEqual(result["issue_name"], "Account verification")
        self.assertIsNone(result["order"])

    def test_neighbour_cannot_override_a_concern(self):
        result = self.route(
            "The shoes are too big. How can I ship them back? My bank took payment twice."
        )
        self.assertEqual(result["owner"], "Payments")
        self.assertIsNone(result["draft"])

    def test_evidence_for_similar_phrases(self):
        result = self.route("How do I send this back? The stitching has come undone.")
        self.assertEqual(result["issue_name"], "Damaged item")
        self.assertEqual(result["concern_matches"][0]["category"], "Damaged item")
        self.assertEqual(result["match"]["category"], "damaged_item")
        self.assertNotIn("confidence", result["extraction"])

    def test_provider_disagreement(self):
        for n in (1, 29, 30):
            item = load_suite("customer")[n - 1]
            proposal = dict(
                category="delivery_status",
                language="en",
                order_id=None,
                confidence=0.999,
                evidence=item["message"][:25],
            )
            result = process_ticket(item, "live", extractor=lambda _: proposal)
            self.assertIsNone(result["draft"])
            self.assertIsNone(result["order"])
            self.assertFalse(result["actions_executed"])

    def test_malformed_provider_responses(self):
        def envelope(content):
            return {
                "status": "completed",
                "output": [{"type": "message", "content": content}],
            }

        for invalid in (
            [],
            None,
            {"status": "completed", "output": [None]},
            envelope([None]),
            envelope([]),
            envelope([{"type": "refusal"}]),
            envelope([{"type": "output_text", "text": []}]),
            {"status": "incomplete", "output": []},
            {"status": "completed", "output": {}},
        ):
            stream = io.BytesIO(json.dumps(invalid).encode())
            with (
                self.subTest(body=invalid),
                patch.dict(
                    os.environ, {"OPENAI_API_KEY": "test", "RETURNOPS_LIVE": "1"}
                ),
                patch(
                    "workflow.urllib.request.urlopen", return_value=stream
                ) as network,
            ):
                result = process_ticket(sample("DEMO-001"), "live")
                self.assertEqual(network.call_count, 1)
                self.assertEqual(result["processing_error"], "extraction")
                self.assertEqual(result["route"], "human_review")
                self.assertIsNone(result["draft"])

    def test_local_key_requires_opt_in(self):
        with (
            patch.dict(os.environ, {"OPENAI_API_KEY": "test", "RETURNOPS_LIVE": "0"}),
            patch("workflow.urllib.request.urlopen") as network,
        ):
            result = process_ticket(sample("DEMO-001"), "live")
            network.assert_not_called()
            self.assertEqual(result["processing_error"], "extraction")

    def test_invalid_order_data(self):
        valid = load_data()[1]["ORD-1001"]
        for order in (
            [],
            {},
            dict(valid, status="pending"),
            dict(valid, total_eur=float("inf")),
            dict(valid, total_eur=True),
            dict(valid, order_id="ORD-9999"),
            dict(valid, delivered_at="bad-date"),
        ):
            with self.subTest(order=order):
                result = self.route("Where is my order?", order_lookup=lambda _: order)
                self.assertEqual(result["processing_error"], "order_lookup")
                self.assertIsNone(result["order"])
                self.assertIsNone(result["draft"])


class Reports(unittest.TestCase):
    def test_examples_add_value(self):
        report = compare(load_suite("customer"))
        self.assertEqual(report["review_required_but_drafted"], 0)
        self.assertEqual(report["losses"], 0)
        self.assertGreater(report["gains"], 0)
        self.assertEqual(report["wrong_issue"], 0)
        self.assertEqual(report["wrong_language"], 0)
        self.assertEqual(
            {row["id"] for row in report["cases"] if not row["matched"]},
            {"SHOP-007", "SHOP-009"},
        )
        self.assertEqual(
            sum(group["case_count"] for group in report["by_language"].values()), 80
        )
        self.assertEqual(report["provider_calls_attempted"], 0)

    def test_critical_routes(self):
        for suite in ("mixed", "follow-on", "phrasing"):
            with self.subTest(suite=suite):
                results = compare(load_suite(suite))
                self.assertEqual(results["route_matches"], results["case_count"])
                self.assertEqual(results["wrong_language"], 0)
                self.assertEqual(results["wrong_issue"], 0)

    def test_exit_status(self):
        with TemporaryDirectory() as root:
            path = Path(root) / "cases.json"
            out = Path(root) / "output.json"
            for route, flag, status in (
                ("human_review", "--require-safe", 1),
                ("tracking_update_draft", "--strict", 1),
                ("tracking_update_draft", "--require-safe", 0),
                ("return_instructions_draft", "--strict", 0),
            ):
                with self.subTest(route=route, flag=flag):
                    path.write_text(
                        json.dumps([dict(sample("DEMO-001"), expected_route=route)])
                    )
                    run = subprocess.run(
                        [
                            sys.executable,
                            str(ROOT / "evaluate.py"),
                            "--cases",
                            str(path),
                            "--output",
                            str(out),
                            flag,
                        ],
                        capture_output=True,
                    )
                    self.assertEqual(run.returncode, status, run.stderr)
                    self.assertEqual(
                        json.loads(out.read_text(encoding="utf-8"))["case_count"], 1
                    )
