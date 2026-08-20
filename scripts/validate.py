#!/usr/bin/env python3
"""Validate coverage, scores, claims, and acceptance gates."""

from __future__ import annotations

import json
import re
from pathlib import Path

from build import (
    ALLOWED_DISPOSITIONS,
    COVERAGE,
    DATASET,
    DIMENSIONS,
    MAX_DIMENSIONS,
    ROOT,
    aggregate_engineers,
    half_up,
    impact_score,
    load_source,
)


def check(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def main() -> None:
    source = load_source()
    dataset = json.loads(DATASET.read_text())
    coverage_doc = json.loads(COVERAGE.read_text())
    initiatives = dataset["initiatives"]
    initiative_map = {item["id"]: item for item in initiatives}
    coverage = coverage_doc["coverage"]
    snapshot = dataset["snapshot"]

    commit_ids = [row["commit_id"] for row in coverage]
    check(len(commit_ids) == len(set(commit_ids)), "Coverage commit IDs must be unique")
    check(len(coverage) == snapshot["commit_total"], "Coverage total must equal frozen Git total")
    check(all(row["disposition"] in ALLOWED_DISPOSITIONS for row in coverage), "Unknown coverage disposition")
    disposition_total = sum(snapshot["disposition_counts"].values())
    check(disposition_total == len(coverage), "Disposition counts must reconcile")

    grouped = {row["commit_id"] for row in coverage if row["disposition"] == "grouped"}
    expected_grouped = {commit_id for item in initiatives for commit_id in item["commit_ids"]}
    check(grouped == expected_grouped, "Grouped coverage must exactly match initiative evidence")

    for initiative in initiatives:
        check(set(initiative["dimensions"]) == set(DIMENSIONS), f"Incomplete dimensions: {initiative['id']}")
        for key, value in initiative["dimensions"].items():
            check(0 <= value <= MAX_DIMENSIONS[key], f"Dimension out of range: {initiative['id']}.{key}")
        check(initiative["impact_potential"] == impact_score(initiative["dimensions"]), f"Bad impact: {initiative['id']}")
        shares = sum(item["contribution_share"] for item in initiative["contributions"])
        check(abs(shares - 1.0) < 1e-9, f"Shares must sum to 1.0: {initiative['id']}")
        check(initiative["evidence_grade"] != "E", f"Grade E cannot be scored: {initiative['id']}")
        check(initiative["delivery_state"] in {"shipped", "reverted", "superseded", "unknown"}, "Bad delivery state")
        check(initiative["measurement_state"] in {"observed", "potential", "awaiting_maturation"}, "Bad measurement state")
        check(initiative["behavioral_predicate"], f"Missing predicate: {initiative['id']}")
        check(initiative["evidence"], f"Missing code/PR evidence: {initiative['id']}")
        if initiative["evidence_grade"] == "D":
            text = json.dumps(initiative).lower()
            check("all users" not in text and "company-wide improvement" not in text, f"Overclaim in {initiative['id']}")
        for contribution in initiative["contributions"]:
            expected = round(initiative["impact_potential"] * contribution["contribution_share"], 2)
            check(contribution["person_initiative_score"] == expected, f"Bad person score: {initiative['id']}")

    reproduced = aggregate_engineers(source, initiatives)
    displayed = dataset["engineers"]
    check(
        [(item["id"], item["rank"], item["aggregate_score"]) for item in reproduced]
        == [(item["id"], item["rank"], item["aggregate_score"]) for item in displayed],
        "Engineer ranks/scores are not reproducible",
    )
    for engineer in displayed[:5]:
        check(engineer["person_initiative_scores"], f"Top-five engineer missing initiative: {engineer['id']}")
        primary = initiative_map[engineer["person_initiative_scores"][0]["initiative_id"]]
        check(primary["evidence_grade"] in {"A", "B", "C", "D"}, "Top five has weak evidence")
        check(primary["reviewer_outputs"] and primary["escalation_result"], "Top five missing review/adjudication")

    sensitivity = snapshot["sensitivity"]
    check(sensitivity["stable_top_five_count"] >= 4, "Fewer than four top-five members are stable")
    check(sensitivity["minimum_top_eight_spearman"] >= 0.80, "Top-eight sensitivity correlation below 0.80")
    serialized = DATASET.read_text().lower()
    check(not re.search(r'"(?:lines_changed|commit_count|pr_count|review_count)"', serialized), "Activity metric leaked into scored dataset")
    check((ROOT / "index.html").exists(), "Dashboard missing")
    print(
        f"Validated {len(coverage)} commits, {len(initiatives)} initiatives, "
        f"top-five stability={sensitivity['stable_top_five_count']}/5, "
        f"minimum rho={sensitivity['minimum_top_eight_spearman']:.3f}"
    )


if __name__ == "__main__":
    main()
