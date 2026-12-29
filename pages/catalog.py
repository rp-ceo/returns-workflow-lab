import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import inbox
from operations import THANKS
import routing
import signals
import workflow


def catalog():
    policy, orders = workflow.load_data()
    patterns = {}
    for name in (
        "ORDER_PATTERN CLAUSE NEGATION SPANISH DETAILS APPAREL_PURCHASE ROUTINE CONVERSATION "
        "REFERENCE_DETAIL REASSURANCE PART_OK OWNERSHIP MISSING_EMAIL STOP_RETURN UNCERTAIN_RISK"
    ).split():
        patterns[name] = getattr(signals, name).pattern
    for name in ("BLOCK_NEGATED", "CONCERN_SPLIT", "EXTRA_REFERENCE", "LOST_REFERENCE"):
        patterns[name] = getattr(routing, name).pattern

    return {
        "policy": policy,
        "thanks": THANKS.pattern,
        "orders": orders,
        "patterns": patterns,
        "override": workflow.OVERRIDE_PATTERNS,
        "checks": inbox.CHECKS,
        "titles": inbox.TITLES,
        "owners": signals.OWNERS,
        "teams": workflow.REVIEW_TEAMS,
        "signals": {
            key: getattr(signals, key)
            for key in (
                "RETURN TRACK HAZARD DAMAGE PAYMENT UNRECOGNISED ACCOUNT "
                "CONTENTS NON_DELIVERY CHANGE WITHDRAW"
            ).split()
        },
        "special": signals.SPECIAL,
        "support": routing.SUPPORT,
        "context": {key: pattern.pattern for key, pattern in routing.CONTEXT.items()},
        "review": routing.REVIEW_CATEGORIES,
        **{
            name: json.loads(
                (ROOT / "data" / f"{name}.json").read_text(encoding="utf-8")
            )
            for name in ("intents", "concerns")
        },
    }


if __name__ == "__main__":
    print(json.dumps(catalog()))
