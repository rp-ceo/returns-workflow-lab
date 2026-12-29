import json

from catalog import ROOT, catalog
from workflow import load_samples, process_ticket


def tickets():
    yield from load_samples()
    for name in (
        "customer-cases",
        "challenge-cases",
        "evaluation-cases",
        "mixed-cases",
        "phrasing",
        "holdout",
        "follow-on",
        "stress",
        "contrasts",
    ):
        path = ROOT / "data" / (name + ".json")
        yield from json.loads(path.read_text(encoding="utf-8"))


def compare(ticket):
    run = process_ticket(ticket)
    return {
        "ticket": run["ticket"],
        "route": run["route"],
        "issue": run["issue_name"],
        "owner": run["owner"],
        "language": (run["extraction"] or {}).get("language"),
        "order": run["order"],
        "checks": [
            [item["code"], item["passed"]]
            for item in run["checks"]
            if item["code"] != "match"
        ],
    }


if __name__ == "__main__":
    print(json.dumps({"catalog": catalog(), "cases": list(map(compare, tickets()))}))
