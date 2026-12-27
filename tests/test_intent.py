import unittest

from workflow import process_ticket, rule_extract


def route(message, sender="alex@example.com", order="ORD-1001"):
    return process_ticket(
        {
            "message": message,
            "sender_email": sender,
            "order_id": order,
            "ticket_id": "T1",
        }
    )


class IntentTests(unittest.TestCase):
    def test_paraphrases(self):
        for text, label, language in (
            ("My jumper is too small. Can I ship it back?", "return_request", "en"),
            ("Any idea when the courier will arrive?", "delivery_status", "en"),
            ("Me gustaría devolverlo, ¿cómo lo hago?", "return_request", "es"),
            ("¿Para cuándo está prevista la entrega?", "delivery_status", "es"),
        ):
            with self.subTest(text=text):
                self.assertEqual(rule_extract({"message": text})["category"], "other")
                result = route(text)
                self.assertEqual(result["match"]["category"], label)
                self.assertEqual(result["extraction"]["language"], language)
                self.assertIsNotNone(result["draft"])

    def test_policy_still_applies(self):
        text = "My jumper is too small. Can I ship it back?"
        for sender, order in (
            ("alex@example.com", "ORD-1004"),
            ("leo@example.com", "ORD-1004"),
            ("mia@example.com", "ORD-1003"),
        ):
            with self.subTest(sender=sender):
                result = route(text, sender, order)
                self.assertIn("match", result)
                self.assertEqual(result["route"], "human_review")
                self.assertIsNone(result["draft"])

    def test_disputes_and_unsupported_requests(self):
        for text in (
            "I tried to return it but the label doesn't scan.",
            "I'd like to return ORD-1001. It's missing a button.",
            "My order never showed up, I need to return it.",
            "Can you arrange a return pickup for Monday?",
            "My package hasn't arrived. Can I return it?",
            "Where is my return?",
            "Please don't send it back.",
            "Quiero cambiar la dirección de entrega. ¿Dónde está mi pedido?",
            "Where is the nearest store?",
            "I see two charges and want to return it.",
        ):
            with self.subTest(text=text):
                result = route(text)
                self.assertEqual(result["route"], "human_review")
                self.assertIsNone(result["draft"])

    def test_no_prediction_for_unrelated_text(self):
        result = route("Please resend my invoice.")
        self.assertNotIn("match", result)
        self.assertEqual(result["route"], "human_review")
