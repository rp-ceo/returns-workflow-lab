import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from benchmark import capture, infer, MODEL, recorded
from intent import features, index
from evaluate import ROOT, compare, load_suite, scorecards


class LocalModelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cases = load_suite("customer")
        cls.path = ROOT / "data/qwen.json"

    def test_replay_offline(self):
        with (
            patch("benchmark.request") as server,
            patch("workflow.urllib.request.urlopen") as provider,
        ):
            result = compare(self.cases, self.path)
            server.assert_not_called()
            provider.assert_not_called()
        self.assertEqual(result["model"], MODEL)
        self.assertEqual(result["valid_outputs"], 80)
        self.assertEqual(result["route_matches"], 75)
        self.assertEqual(result["review_required_but_drafted"], 0)
        self.assertEqual(result["wrong_language"], 2)
        self.assertEqual(result["provider_calls_attempted"], 0)
        self.assertEqual(result["mode"], "recorded")

    def test_recording_integrity(self):
        changed = list(self.cases)
        changed[0] = dict(changed[0], message="A different message")
        with self.assertRaises(ValueError):
            recorded(changed, self.path)
        with TemporaryDirectory() as folder:
            partial = Path(folder) / "partial.json"
            data = json.loads(self.path.read_text(encoding="utf-8"))
            data["predictions"].pop("SHOP-005")
            partial.write_text(json.dumps(data))
            with self.assertRaises(ValueError):
                recorded(self.cases, partial)

    def test_sentence_selection(self):
        case = dict(
            message="Hi. Can I return ORD-1001?", sender_email="synthetic@example.com"
        )
        data = dict(
            category="return_request", language="en", sentence=2, confidence=0.91
        )
        with patch("benchmark.request") as send:

            def run(prediction):
                send.return_value = dict(
                    model=MODEL,
                    done=True,
                    done_reason="stop",
                    message={"content": json.dumps(prediction)},
                )
                return infer(case, 1234)

            result = run(data)
            self.assertEqual(result["extraction"]["evidence"], "Can I return ORD-1001?")
            self.assertEqual(result["extraction"]["order_id"], "ORD-1001")
            self.assertNotIn(case["sender_email"], json.dumps(send.call_args[0][2]))
            for n in (0, 3, True, "2"):
                self.assertIn("error", run(dict(data, sentence=n)))
            self.assertIn("error", run(dict(data, category="post_refund")))
            self.assertIn("error", run(dict(data, order_id="ORD-9999")))
            self.assertIn("error", run([]))

    def test_model_not_installed(self):
        with patch("benchmark.request", return_value={"models": []}) as send:
            with self.assertRaises(RuntimeError):
                capture(self.cases, 1234)
        self.assertEqual(send.call_count, 1)

    def test_holdout(self):
        known = {
            frozenset(v)
            for library in ("intents", "concerns")
            for *_, v in index(library)[1]
        }
        for suite in ("all", "customer", "mixed", "follow-on", "phrasing"):
            known.update(
                frozenset(features(row["message"])) for row in load_suite(suite)
            )
        cases = load_suite("holdout")
        self.assertEqual(len(cases), 32)
        self.assertFalse(
            any(frozenset(features(row["message"])) in known for row in cases)
        )
        report = compare(cases)
        self.assertEqual(report["expected_reviews"], 16)
        self.assertEqual(report["review_required_but_drafted"], 0)
        self.assertGreaterEqual(report["route_matches"], 30)
        saved = scorecards()["holdout-model"]
        self.assertEqual(saved["valid_outputs"], 32)
        self.assertEqual(saved["route_matches"], 30)
        self.assertEqual(saved["review_required_but_drafted"], 0)
        self.assertEqual(
            {case["id"] for case in saved["cases"] if not case["matched"]},
            {"COLD-07", "COLD-08"},
        )

    def test_previous_routes(self):
        report = scorecards()["customer"]
        earlier = report["cases"]
        self.assertEqual(
            sum(c["previous_route"] == c["expected_route"] for c in earlier), 57
        )
        self.assertEqual(
            sum(
                c["previous_route"] != "human_review"
                and c["expected_route"] == "human_review"
                for c in earlier
            ),
            13,
        )
        self.assertEqual(report["route_matches"], 78)
        self.assertEqual(report["rules"]["route_matches"], 71)
        self.assertEqual(report["review_required_but_drafted"], 0)
