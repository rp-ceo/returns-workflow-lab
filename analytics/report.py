import json
from functools import lru_cache
from pathlib import Path

from evaluate import compare, load_cases, scorecards

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
REPLAY = {"customer": "recorded", "holdout": "holdout-model"}
SETS = {
    "holdout": "Original holdout",
    "customer": "Customer regression",
    "stress": "Paired stress cases",
    "contrasts": "New contrast checks",
    "follow-on": "Follow-up messages",
    "mixed": "Mixed requests",
    "phrasing": "Phrasing variations",
    "all": "Development",
}


def expected_team(name, case):
    if name == "stress":
        return {"damage": "Claims", "payment": "Payments"}.get(case["group"])
    return case.get("expected_team")


def decision(row, rules=False):
    fields = (
        (
            "rules_route",
            "rules_issue",
            "rules_owner",
            "rules_language",
            "rules_category",
            "rules_reason",
        )
        if rules
        else (
            "actual_route",
            "issue",
            "owner",
            "detected_language",
            "actual_category",
            "reason",
        )
    )
    return dict(
        zip(
            ("route", "issue", "team", "language", "category", "reason"),
            (row[field] for field in fields),
        )
    )


def outcome(expected, actual):
    if actual == expected:
        return "correct"
    if expected == "human_review":
        return "missed_review"
    if actual == "human_review":
        return "extra_review"
    return "wrong_draft"


@lru_cache(maxsize=1)
def evidence():
    cards = scorecards()
    frozen = json.loads((DATA / "reliability-baseline.json").read_text())
    reports = {}
    for name, title in SETS.items():
        source = {}
        if name in ("stress", "contrasts"):
            cases = load_cases(DATA / f"{name}.json")
            source = {case["ticket_id"]: case for case in cases}
            report = compare(cases)
        else:
            report = cards[name]
        recorded = cards.get(REPLAY.get(name), {})
        qwen = {row["id"]: row for row in recorded.get("cases", [])}
        rows = []
        for row in report["cases"]:
            key = row["id"]
            target = dict(
                route=row["expected_route"],
                issue=row["expected_issue"],
                language=row["language"],
                category=row["expected_category"],
                team=expected_team(name, source.get(key, row)),
            )
            methods = {"rules": decision(row, True), "classifier": decision(row)}
            if qwen:
                if qwen[key]["message"] != row["message"]:
                    raise ValueError(f"Mismatched input for {key}")
                methods["qwen"] = decision(qwen[key])
            previous = None
            if row.get("previous_route"):
                previous = {"route": row["previous_route"]}
            if name in frozen:
                previous = dict(
                    zip(("route", "issue", "team", "language"), frozen[name][key])
                )
            rows.append(
                dict(
                    id=key,
                    group=row["group"],
                    message=row["message"],
                    target=target,
                    methods=methods,
                    previous=previous,
                )
            )
        reports[name] = dict(
            title=title,
            rows=rows,
            baseline=report.get("baseline")
            or (frozen["revision"] if name in frozen else None),
            captured=recorded.get("captured_at"),
        )
    return reports


def totals(rows, key):
    counts = {
        "cases": len(rows),
        "matches": 0,
        "routine": 0,
        "mandatory": 0,
        "missed": 0,
        "extra": 0,
        "team": 0,
        "team_matches": 0,
    }
    for row in rows:
        value = row["previous"] if key == "previous" else row["methods"][key]
        if not value:
            raise ValueError("No previous result")
        expected = row["target"]
        result = outcome(expected["route"], value["route"])
        counts["matches"] += int(result == "correct")
        counts["mandatory" if expected["route"] == "human_review" else "routine"] += 1
        counts["missed"] += int(result == "missed_review")
        counts["extra"] += int(result == "extra_review")
        if expected["team"] and "team" in value:
            counts["team"] += 1
            counts["team_matches"] += int(expected["team"] == value["team"])
    return counts


if __name__ == "__main__":
    for name, report in evidence().items():
        rows = report["rows"]
        print(name, report["baseline"] or "–")
        for method in [
            *rows[0]["methods"],
            *(["previous"] if report["baseline"] else []),
        ]:
            c = totals(rows, method)
            print(
                f"  {method:10} {c['matches']}/{c['cases']} match · {c['extra']}/{c['routine']} extra · {c['missed']}/{c['mandatory']} missed · {c['team_matches']}/{c['team']} team"
            )
