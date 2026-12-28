import math
import re
from datetime import date


def validate_order(order, reference):
    fields = {
        "order_id",
        "customer_email",
        "status",
        "delivered_at",
        "total_eur",
        "country",
        "tracking_reference",
    }
    if not isinstance(order, dict) or set(order) != fields:
        raise ValueError("Invalid order schema.")
    if order["order_id"] != reference or order["status"] not in (
        "delivered",
        "in_transit",
    ):
        raise ValueError("Unexpected order identity/status.")
    if not all(
        isinstance(order[k], str) and order[k]
        for k in ("customer_email", "country", "tracking_reference")
    ):
        raise ValueError("Missing order fields.")
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", order["customer_email"]):
        raise ValueError("Invalid customer email.")
    amount = order["total_eur"]
    if (
        isinstance(amount, bool)
        or not isinstance(amount, (int, float))
        or not math.isfinite(amount)
        or amount < 0
    ):
        raise ValueError("Invalid order value.")
    if order["status"] == "in_transit" and order["delivered_at"] is not None:
        raise ValueError("Inconsistent delivery record.")
    if order["delivered_at"] is not None:
        date.fromisoformat(order["delivered_at"])
    if order["status"] == "delivered" and order["delivered_at"] is None:
        raise ValueError("Delivered order has no date.")
    return order
