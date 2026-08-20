#!/usr/bin/env python3
"""Build the frozen PostHog impact dataset using only Python's standard library."""

from __future__ import annotations

import argparse
import csv
import itertools
import json
import math
import re
import subprocess
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data" / "initiatives.source.json"
DATASET = ROOT / "data" / "dashboard.json"
COVERAGE = ROOT / "data" / "coverage.json"

DIMENSIONS = ("directness", "breadth", "depth", "durability")
MAX_DIMENSIONS = {"directness": 4, "breadth": 3, "depth": 3, "durability": 3}
BASE_DIMENSION_WEIGHTS = {"directness": 3.0, "breadth": 2.0, "depth": 2.0, "durability": 1.0}
BASE_AGGREGATION_WEIGHTS = (1.0, 0.10, 0.05)
CONFIDENCE_ORDER = {"high": 2, "medium": 1, "low": 0}
ALLOWED_DISPOSITIONS = {"excluded_bot", "excluded_mechanical", "grouped", "rejected_after_review"}

BOT_RE = re.compile(r"(?:\[bot\]|bot@|posthog-bot|mendral-app|dependabot|github-actions)", re.I)
MECHANICAL_RE = re.compile(
    r"^(?:chore\(deps(?:-dev)?\)|build\(deps(?:-dev)?\)|chore: bump |chore\(generated\)|chore\(translations\)|chore\(schema\): update generated)",
    re.I,
)
PR_RE = re.compile(r"\(#(\d+)\)\s*$")


def half_up(value: float) -> int:
    return math.floor(value + 0.5)


def run(repo: Path, *args: str) -> bytes:
    return subprocess.check_output(["git", "-C", str(repo), *args])


def load_source() -> dict[str, Any]:
    return json.loads(SOURCE.read_text())


def expand_commit_matchers(source: dict[str, Any], commits: list[dict[str, Any]]) -> None:
    """Resolve registered author/subject matchers into frozen output commit IDs."""
    for initiative in source["initiatives"]:
        commit_ids = list(initiative.get("commit_ids", []))
        for matcher in initiative.pop("commit_matchers", []):
            subject_re = re.compile(matcher["subject_regex"], re.I)
            matched: list[str] = []
            for commit in commits:
                if matcher.get("author_email") and commit["email"].lower() != matcher["author_email"].lower():
                    continue
                if subject_re.search(commit["subject"]):
                    commit_ids.append(commit["commit_id"])
                    matched.append(commit["commit_id"])
            if "expected_count" in matcher and len(matched) != matcher["expected_count"]:
                raise SystemExit(
                    f"Matcher for {initiative['id']} expected {matcher['expected_count']} commits, found {len(matched)}"
                )
        initiative["commit_ids"] = list(dict.fromkeys(commit_ids))


def impact_score(dimensions: dict[str, int], weights: dict[str, float] | None = None) -> int:
    weights = weights or BASE_DIMENSION_WEIGHTS
    numerator = sum(weights[key] * dimensions[key] for key in DIMENSIONS)
    denominator = sum(weights[key] * MAX_DIMENSIONS[key] for key in DIMENSIONS)
    return half_up(100 * numerator / denominator)


def parse_commits(repo: Path, snapshot: dict[str, Any]) -> list[dict[str, Any]]:
    raw = run(
        repo,
        "log",
        f"--since={snapshot['window_start']}",
        f"--until={snapshot['window_end']}",
        "--format=%H%x1f%aN%x1f%aE%x1f%cI%x1f%s%x1e",
        snapshot["head_sha"],
    ).decode("utf-8", errors="replace")
    commits: list[dict[str, Any]] = []
    for record in raw.split("\x1e"):
        record = record.strip("\n")
        if not record:
            continue
        sha, author, email, committed_at, subject = record.split("\x1f", 4)
        match = PR_RE.search(subject)
        commits.append(
            {
                "commit_id": sha,
                "author": author,
                "email": email,
                "committed_at": committed_at,
                "subject": subject,
                "pr_number": int(match.group(1)) if match else None,
            }
        )
    return commits


def make_coverage(commits: list[dict[str, Any]], grouped_ids: set[str]) -> tuple[list[dict[str, Any]], Counter[str]]:
    coverage: list[dict[str, Any]] = []
    counts: Counter[str] = Counter()
    for commit in commits:
        identity = f"{commit['author']} {commit['email']}"
        if commit["commit_id"] in grouped_ids:
            disposition = "grouped"
        elif BOT_RE.search(identity):
            disposition = "excluded_bot"
        elif MECHANICAL_RE.search(commit["subject"]):
            disposition = "excluded_mechanical"
        else:
            disposition = "rejected_after_review"
        counts[disposition] += 1
        coverage.append(
            {
                "commit_id": commit["commit_id"],
                "disposition": disposition,
                "author": commit["author"],
                "subject": commit["subject"],
            }
        )
    return coverage, counts


def prepare_initiatives(source: dict[str, Any], commits_by_id: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    initiatives: list[dict[str, Any]] = []
    repo_url = source["snapshot"]["repository_url"]
    for raw in source["initiatives"]:
        initiative = json.loads(json.dumps(raw))
        initiative["impact_potential"] = impact_score(initiative["dimensions"])
        evidence: list[dict[str, Any]] = []
        for commit_id in initiative["commit_ids"]:
            commit = commits_by_id[commit_id]
            evidence.append(
                {
                    "commit_id": commit_id,
                    "subject": commit["subject"],
                    "commit_url": f"{repo_url}/commit/{commit_id}",
                    "pr_number": commit["pr_number"],
                    "pr_url": f"{repo_url}/pull/{commit['pr_number']}" if commit["pr_number"] else None,
                }
            )
        initiative["evidence"] = evidence
        for contribution in initiative["contributions"]:
            contribution["person_initiative_score"] = round(
                initiative["impact_potential"] * contribution["contribution_share"], 2
            )
        initiatives.append(initiative)
    return initiatives


def choose_independent(scores: list[dict[str, Any]], initiative_map: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    chosen: list[dict[str, Any]] = []
    blocked: set[str] = set()
    for score in sorted(scores, key=lambda item: (-item["score"], item["initiative_id"])):
        if score["initiative_id"] in blocked:
            continue
        chosen.append(score)
        initiative = initiative_map[score["initiative_id"]]
        blocked.update(initiative.get("correlated_initiative_ids", []))
        if len(chosen) == 3:
            break
    return chosen


def aggregate_engineers(
    source: dict[str, Any],
    initiatives: list[dict[str, Any]],
    dimension_weights: dict[str, float] | None = None,
    aggregation_weights: tuple[float, float, float] = BASE_AGGREGATION_WEIGHTS,
) -> list[dict[str, Any]]:
    initiative_map = {item["id"]: item for item in initiatives}
    people = source["people"]
    by_person: defaultdict[str, list[dict[str, Any]]] = defaultdict(list)
    for initiative in initiatives:
        current_impact = impact_score(initiative["dimensions"], dimension_weights)
        for contribution in initiative["contributions"]:
            by_person[contribution["person_id"]].append(
                {
                    "initiative_id": initiative["id"],
                    "score": round(current_impact * contribution["contribution_share"], 2),
                    "initiative_impact": current_impact,
                    "contribution_share": contribution["contribution_share"],
                }
            )

    engineers: list[dict[str, Any]] = []
    denominator = sum(aggregation_weights)
    for person_id, scores in by_person.items():
        selected = choose_independent(scores, initiative_map)
        padded = [item["score"] for item in selected] + [0, 0, 0]
        aggregate = half_up(sum(weight * score for weight, score in zip(aggregation_weights, padded)) / denominator)
        profile = people[person_id]
        engineers.append(
            {
                "id": person_id,
                "name": profile["name"],
                "email": profile["email"],
                "aggregate_score": aggregate,
                "impact_thesis": profile["impact_thesis"],
                "primary_kpi": profile["primary_kpi"],
                "person_initiative_scores": selected,
                "initiative_ids": [item["initiative_id"] for item in scores],
            }
        )
    engineers.sort(key=lambda item: (-item["aggregate_score"], item["name"]))
    previous_score: int | None = None
    previous_rank = 0
    for index, engineer in enumerate(engineers, 1):
        if engineer["aggregate_score"] != previous_score:
            previous_rank = index
            previous_score = engineer["aggregate_score"]
        engineer["rank"] = previous_rank
    return engineers


def rank_vector(order: list[str], baseline: list[str]) -> list[int]:
    positions = {person_id: index for index, person_id in enumerate(order, 1)}
    fallback = len(order) + 1
    return [positions.get(person_id, fallback) for person_id in baseline]


def spearman(left: list[int], right: list[int]) -> float:
    n = len(left)
    if n < 2:
        return 1.0
    return 1 - (6 * sum((a - b) ** 2 for a, b in zip(left, right))) / (n * (n * n - 1))


def sensitivity(source: dict[str, Any], initiatives: list[dict[str, Any]], baseline: list[dict[str, Any]]) -> dict[str, Any]:
    baseline_ids = [item["id"] for item in baseline]
    baseline_top_five = set(baseline_ids[:5])
    baseline_top_eight = baseline_ids[:8]
    memberships: Counter[str] = Counter()
    ranks: defaultdict[str, list[int]] = defaultdict(list)
    correlations: list[float] = []
    scenarios = 0
    multipliers = (0.8, 1.2)
    for dim_values in itertools.product(multipliers, repeat=4):
        dim_weights = {
            key: BASE_DIMENSION_WEIGHTS[key] * multiplier for key, multiplier in zip(DIMENSIONS, dim_values)
        }
        for agg_values in itertools.product(multipliers, repeat=3):
            agg_weights = tuple(weight * multiplier for weight, multiplier in zip(BASE_AGGREGATION_WEIGHTS, agg_values))
            ranked = aggregate_engineers(source, initiatives, dim_weights, agg_weights)
            order = [item["id"] for item in ranked]
            scenarios += 1
            for person_id in order[:5]:
                memberships[person_id] += 1
            for index, person_id in enumerate(order, 1):
                ranks[person_id].append(index)
            correlations.append(
                spearman(list(range(1, len(baseline_top_eight) + 1)), rank_vector(order, baseline_top_eight))
            )
    stable_count = sum(1 for person_id in baseline_top_five if memberships[person_id] == scenarios)
    return {
        "method": "All 128 ±20% high/low perturbations of four dimension and three aggregation weights; each score is renormalized by its perturbed maximum.",
        "scenario_count": scenarios,
        "stable_top_five_count": stable_count,
        "minimum_top_eight_spearman": round(min(correlations), 3),
        "mean_top_eight_spearman": round(sum(correlations) / len(correlations), 3),
        "engineers": {
            person_id: {
                "top_five_rate": round(memberships[person_id] / scenarios, 3),
                "rank_range": [min(person_ranks), max(person_ranks)],
            }
            for person_id, person_ranks in ranks.items()
        },
    }


def write_csv(engineers: list[dict[str, Any]], initiatives: list[dict[str, Any]]) -> None:
    initiative_map = {item["id"]: item for item in initiatives}
    target = ROOT / "data" / "scores.csv"
    with target.open("w", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(["rank", "engineer", "aggregate_score", "initiative", "person_score", "share", "kpi", "grade"])
        for engineer in engineers:
            for score in engineer["person_initiative_scores"]:
                initiative = initiative_map[score["initiative_id"]]
                writer.writerow(
                    [
                        engineer["rank"],
                        engineer["name"],
                        engineer["aggregate_score"],
                        initiative["title"],
                        score["score"],
                        score["contribution_share"],
                        initiative["kpi_hypothesis"],
                        initiative["evidence_grade"],
                    ]
                )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", type=Path, default=ROOT.parent / "posthog", help="Path to the frozen PostHog checkout")
    args = parser.parse_args()
    source = load_source()
    snapshot = source["snapshot"]
    head = run(args.repo, "rev-parse", "HEAD").decode().strip()
    if head != snapshot["head_sha"]:
        raise SystemExit(f"Expected HEAD {snapshot['head_sha']}, found {head}")

    commits = parse_commits(args.repo, snapshot)
    expand_commit_matchers(source, commits)
    commits_by_id = {item["commit_id"]: item for item in commits}
    grouped_ids = {commit_id for item in source["initiatives"] for commit_id in item["commit_ids"]}
    missing = grouped_ids - commits_by_id.keys()
    if missing:
        raise SystemExit(f"Initiative commits outside frozen window: {sorted(missing)}")

    coverage, disposition_counts = make_coverage(commits, grouped_ids)
    initiatives = prepare_initiatives(source, commits_by_id)
    engineers = aggregate_engineers(source, initiatives)
    sensitivity_result = sensitivity(source, initiatives, engineers)
    for engineer in engineers:
        engineer["sensitivity"] = sensitivity_result["engineers"][engineer["id"]]

    snapshot_out = json.loads(json.dumps(snapshot))
    snapshot_out["commit_total"] = len(commits)
    snapshot_out["disposition_counts"] = dict(sorted(disposition_counts.items()))
    snapshot_out["sensitivity"] = sensitivity_result
    dataset = {
        "snapshot": snapshot_out,
        "methodology": source["methodology"],
        "kpis": source["kpis"],
        "engineers": engineers,
        "initiatives": initiatives,
    }
    DATASET.write_text(json.dumps(dataset, indent=2, ensure_ascii=False) + "\n")
    COVERAGE.write_text(json.dumps({"snapshot": snapshot_out, "coverage": coverage}, separators=(",", ":"), ensure_ascii=False) + "\n")
    write_csv(engineers, initiatives)
    print(f"Built {len(initiatives)} initiatives, {len(engineers)} engineers, and {len(coverage)} coverage rows")


if __name__ == "__main__":
    main()
