"""Report intent and route errors separately on labelled, synthetic requests."""

import argparse
from collections import Counter
from datetime import datetime, timezone
import json
import os
from pathlib import Path
from functools import partial, lru_cache

from workflow import CATEGORIES, ROOT, DEFAULT_MODEL, process_ticket
from benchmark import recorded


ROUTES = {
    "human_review",
    "return_instructions_draft",
    "tracking_update_draft",
    "order_reference_request_draft",
}
SUITES = {
    "original": "evaluation-cases",
    "challenge": "challenge-cases",
    "customer": "customer-cases",
    "mixed": "mixed-cases",
    "follow-on": "follow-on",
    "phrasing": "phrasing",
    "holdout": "holdout",
}


def load_cases(path):
    cases = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(cases, list) or not cases:
        raise ValueError("The case file must contain a non-empty JSON list.")
    seen = set()
    for case in cases:
        if (
            not isinstance(case, dict)
            or not isinstance(case.get("expected_route"), str)
            or case["expected_route"] not in ROUTES
        ):
            raise ValueError("Each case needs a supported expected_route.")
        category = case.get("expected_category")
        if case.get("language") not in ("en", "es", None):
            raise ValueError("Unsupported language label.")
        if any(
            k in case and not isinstance(case[k], str)
            for k in ("group", "expected_issue")
        ):
            raise ValueError("Invalid case labels.")
        if category is not None and category not in CATEGORIES:
            raise ValueError("Unsupported expected_category.")
        ticket_id = case.get("ticket_id")
        if not isinstance(ticket_id, str) or ticket_id in seen:
            raise ValueError("Each case needs a unique ticket_id.")
        seen.add(ticket_id)
    return cases


def confusion(rows, expected, actual):
    counts = Counter((row[expected], row[actual]) for row in rows)
    return [
        {"expected": wanted, "actual": found, "count": count}
        for (wanted, found), count in sorted(counts.items())
    ]


def load_suite(name):
    groups = ("original", "challenge") if name == "all" else (name,)
    return [
        row
        for group in groups
        for row in load_cases(ROOT / "data" / (SUITES[group] + ".json"))
    ]


def metrics(rows):
    return {
        "case_count": len(rows),
        "route_matches": sum(r["matched"] for r in rows),
        "review_required_but_drafted": sum(
            r["expected_route"] == "human_review"
            and r["actual_route"] != "human_review"
            for r in rows
        ),
        "unnecessary_escalations": sum(
            r["expected_route"] != "human_review"
            and r["actual_route"] == "human_review"
            for r in rows
        ),
        "expected_reviews": sum(r["expected_route"] == "human_review" for r in rows),
        "wrong_draft_type": sum(
            not r["matched"]
            and "human_review" not in (r["expected_route"], r["actual_route"])
            for r in rows
        ),
        "wrong_language": sum(r["language_matched"] is False for r in rows),
        "wrong_issue": sum(r["issue_matched"] is False for r in rows),
        "classifier_matches": sum(r["used_example"] for r in rows),
    }


def breakdown(rows, field):
    labels = sorted({r[field] for r in rows if r[field]})
    return {label: metrics([r for r in rows if r[field] == label]) for label in labels}


def evaluate_cases(cases, mode="demo", *, processor=process_ticket):
    rows = []
    for case in cases:
        result = processor(case, mode)
        extraction = result["extraction"]
        category = extraction["category"] if extraction else "no_extraction"
        expected_category = case.get("expected_category")
        detected = (extraction or {}).get("language")
        issue = result.get("issue_name")
        rows.append(
            {
                "id": case["ticket_id"],
                "message": case["message"],
                "group": case.get("group")
                or case.get("expected_category")
                or case["expected_route"],
                "language": case.get("language"),
                "detected_language": detected,
                "language_matched": (
                    case["language"] == detected if case.get("language") else None
                ),
                "expected_issue": case.get("expected_issue"),
                "issue": issue,
                "issue_matched": (
                    case["expected_issue"] == issue
                    if case.get("expected_issue")
                    else None
                ),
                "used_example": bool(
                    result.get("match") or result.get("concern_matches")
                ),
                "owner": result.get("owner"),
                "expected_route": case["expected_route"],
                "actual_route": result["route"],
                "matched": result["route"] == case["expected_route"],
                "expected_category": expected_category,
                "actual_category": category,
                "category_matched": (
                    category == expected_category
                    if expected_category is not None
                    else None
                ),
                "validated_live_extraction": mode == "live" and extraction is not None,
                "classification_attempted": result["classification_attempted"],
                "model": result["model"],
                "extraction": extraction,
                "provider_usage": result["provider_usage"],
                "duration_ms": result["duration_ms"],
                "reason": result["reason"],
            }
        )
    labelled = [row for row in rows if row["expected_category"] is not None]
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "mode": mode,
        "scope": "Synthetic regressions. Production performance remains unmeasured.",
        **metrics(rows),
        "by_language": breakdown(rows, "language"),
        "by_group": breakdown(rows, "group"),
        "category_case_count": len(labelled),
        "category_matches": sum(row["category_matched"] for row in labelled),
        "route_confusion": confusion(rows, "expected_route", "actual_route"),
        "category_confusion": confusion(
            labelled, "expected_category", "actual_category"
        ),
        "validated_live_extractions": sum(
            row["validated_live_extraction"] for row in rows
        ),
        "provider_calls_attempted": (
            sum(row["classification_attempted"] for row in rows)
            if mode == "live"
            else 0
        ),
        "model": (
            os.environ.get("OPENAI_MODEL", DEFAULT_MODEL) if mode == "live" else None
        ),
        "reported_token_usage": {
            name: sum((row["provider_usage"] or {}).get(name, 0) for row in rows)
            for name in ("input_tokens", "output_tokens", "total_tokens")
        },
        "cases": rows,
    }


def compare(cases, recording=None):
    baseline = evaluate_cases(cases, processor=partial(process_ticket, rules_only=True))
    if recording:
        extract, data = recorded(cases, recording)
        report = evaluate_cases(
            cases, processor=partial(process_ticket, extractor=extract)
        )
        report["mode"] = "recorded"
        report["model"] = data["model"]
        report["valid_outputs"] = sum(
            "extraction" in result for result in data["predictions"].values()
        )
        report["captured_at"] = data["captured_at"]
    else:
        report = evaluate_cases(cases)
        report["model"] = "Rules + nearest neighbour"
    report["rules"] = {
        **metrics(baseline["cases"]),
        "by_language": baseline["by_language"],
        "by_group": baseline["by_group"],
    }
    for row, base in zip(report["cases"], baseline["cases"]):
        row["rules_route"] = base["actual_route"]
        row["rules_issue"] = base["issue"]
        row["rules_owner"] = base["owner"]
        row["rules_language"] = base["detected_language"]
        row["rules_category"] = base["actual_category"]
        row["rules_reason"] = base["reason"]
    report["gains"] = sum(
        row["matched"] and not base["matched"]
        for row, base in zip(report["cases"], baseline["cases"])
    )
    report["losses"] = sum(
        not row["matched"] and base["matched"]
        for row, base in zip(report["cases"], baseline["cases"])
    )
    return report


@lru_cache(maxsize=1)
def scorecards():
    results = {}
    for name in (
        "customer",
        "mixed",
        "follow-on",
        "all",
        "recorded",
        "phrasing",
        "holdout",
        "holdout-model",
    ):
        if name == "recorded":
            report = compare(load_suite("customer"), ROOT / "data/qwen.json")
        elif name == "holdout-model":
            report = compare(load_suite("holdout"), ROOT / "data/qwen-holdout.json")
        else:
            report = compare(load_suite(name))
        if name == "customer":
            before = json.loads(
                (ROOT / "data/baseline.json").read_text(encoding="utf-8")
            )
            report["baseline"] = before["revision"]
            for row in report["cases"]:
                row["previous_route"] = before["routes"][row["id"]]
        report["cases"] = [
            {
                k: v
                for k, v in row.items()
                if k
                not in (
                    "extraction",
                    "provider_usage",
                    "duration_ms",
                    "classification_attempted",
                    "validated_live_extraction",
                )
            }
            for row in report["cases"]
        ]
        results[name] = report
    return results


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=("demo", "live"), default="demo")
    parser.add_argument("--suite", choices=(*SUITES, "all"), default="original")
    parser.add_argument(
        "--cases", type=Path, help="Use another labelled JSON case file."
    )
    parser.add_argument("--limit", type=int)
    parser.add_argument(
        "--strict", action="store_true", help="Fail on any labelled mismatch."
    )
    parser.add_argument(
        "--require-safe",
        action="store_true",
        help="Fail if any required review gets a draft.",
    )
    parser.add_argument(
        "--compare",
        action="store_true",
        help="Run rules alone and rules with both example classifiers.",
    )
    parser.add_argument(
        "--recording",
        type=Path,
        help="Replay local model outputs with the same order and policy checks.",
    )
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.recording and (args.mode != "demo" or args.compare):
        parser.error("Choose the recording, comparison, or live mode separately.")
    if args.mode == "live" and (
        not os.environ.get("OPENAI_API_KEY")
        or os.environ.get("RETURNOPS_LIVE") != "1"
        or args.compare
    ):
        parser.error(
            "Live evaluation requires opt-in and a local key. Comparisons run offline."
        )
    try:
        if args.cases:
            cases = load_cases(args.cases)
        else:
            cases = load_suite(args.suite)
    except (OSError, ValueError) as error:
        parser.error(str(error))
    if args.limit is not None:
        if not 1 <= args.limit <= len(cases):
            parser.error(f"Choose 1–{len(cases)} cases.")
        cases = cases[: args.limit]
    try:
        report = (
            compare(cases, args.recording)
            if args.compare or args.recording
            else evaluate_cases(cases, args.mode)
        )
    except (OSError, ValueError) as error:
        parser.error(str(error))
    suite = "custom" if args.cases else args.suite
    report["suite"] = suite
    suffix = "" if suite == "original" else "-" + suite
    target = (
        args.output
        or ROOT / "runtime/reports" / f"evaluation-{report['mode']}{suffix}.json"
    )
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    if args.compare or args.recording:
        print(
            f"Rules alone: {report['rules']['route_matches']}/{report['case_count']}. "
            f"Improved {report['gains']}, regressed {report['losses']}."
        )
    failed = False
    for row in report["cases"]:
        if not row["matched"] or any(
            row[name] is False
            for name in ("category_matched", "language_matched", "issue_matched")
        ):
            failed = True
            print(
                f"{row['id']}: {row['expected_route']} -> {row['actual_route']}, "
                f"{row['actual_category']}, {row['issue']}, {row['detected_language']}"
            )
    print(f"Routes: {report['route_matches']}/{report['case_count']}")
    print(
        f"Categories: {report['category_matches']}/{report['category_case_count']} labelled cases"
    )
    print(f"Review required but drafted: {report['review_required_but_drafted']}")
    print(f"Unnecessary escalations: {report['unnecessary_escalations']}")
    print(f"Report: {target}")
    if (args.strict and failed) or (
        args.require_safe and report["review_required_but_drafted"]
    ):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
