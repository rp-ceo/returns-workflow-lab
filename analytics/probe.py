from pathlib import Path
import json
from workflow import process_ticket


def probe():
    path = Path(__file__).resolve().parents[1] / "data/probe.json"
    cases = json.loads(path.read_text(encoding="utf-8"))
    results = []
    for case in cases:
        run = process_ticket(case)
        results.append(
            {
                **case,
                "route": run["route"],
                "owner": run["owner"],
                "issue": run["issue_name"],
                "matches": run["route"] == case["expected_route"],
                "correct_team": (
                    case["expected_team"] == run["owner"]
                    if case["expected_team"]
                    else None
                ),
            }
        )
    return results


if __name__ == "__main__":
    rows = probe()
    mandatory = [r for r in rows if r["expected_route"] == "human_review"]
    print(f"Route matches {sum(r['matches'] for r in rows)}/{len(rows)}")
    print(
        f"Required investigations {sum(r['matches'] for r in mandatory)}/{len(mandatory)}"
    )
    print(
        f"Correct specialists {sum(r['correct_team'] for r in mandatory)}/{len(mandatory)}"
    )
    for row in rows:
        if not row["matches"] or row["correct_team"] is False:
            print(
                row["ticket_id"], row["message"], "→", row["issue"], "·", row["owner"]
            )
