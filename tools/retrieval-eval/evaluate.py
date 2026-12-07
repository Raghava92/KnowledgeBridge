"""Offline retrieval metrics for Knowledge Bridge.

Reads the gold questions (backend/src/test/resources/eval/questions.json) and a run file written by the live evaluation test
(LiveEvalIT: backend/target/evaluation/phase1-eval-<date>.json, one ranked list of document names per question), then reports
recall@k, hit rate@k, MRR and nDCG@k. A saved baseline turns it into a gate: `compare` exits 1 when any metric got worse.

Standard library only. Usage:
    python -I tools/retrieval-eval/evaluate.py report   --gold GOLD --run RUN
    python -I tools/retrieval-eval/evaluate.py baseline --gold GOLD --run RUN --out BASELINE
    python -I tools/retrieval-eval/evaluate.py compare  --gold GOLD --run RUN --baseline BASELINE
    python -I tools/retrieval-eval/evaluate.py --self-test
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Sequence, TextIO

KS: tuple[int, ...] = (1, 3, 5, 10)
RELEVANCE_KINDS = frozenset({"answerable", "conflict"})
# Higher is better for these; a drop larger than TOLERANCE is a regression.
HIGHER_IS_BETTER = ("mrr", *(f"{name}@{k}" for k in KS for name in ("recall", "hit_rate", "ndcg")), "hard_negative_accuracy")
# These must not increase at all.
MUST_NOT_RISE = ("invalid_citations", "restricted_leaks")
TOLERANCE = 0.02
LATENCY_RATIO = 1.25


@dataclass(frozen=True)
class Question:
    id: str
    kind: str
    expected: tuple[str, ...]
    must_rank_above: str | None


class EvalError(Exception):
    """The gold or run file cannot be scored; the message says why."""


def emit(text: str, stream: TextIO = sys.stdout) -> None:
    """The command's own output: results go to stdout, problems to stderr."""
    stream.write(text + "\n")


def load_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise EvalError(f"cannot read {path}: {error}") from error


def parse_gold(raw: Any) -> list[Question]:
    if not isinstance(raw, list):
        raise EvalError("the gold file must be a list of questions")
    questions: list[Question] = []
    for item in raw:
        if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not isinstance(item.get("kind"), str):
            raise EvalError(f"a gold question needs an id and a kind: {item!r}")
        expected = item.get("expected", [])
        if not isinstance(expected, list) or not all(isinstance(name, str) for name in expected):
            raise EvalError(f"expected must be a list of names in {item['id']}")
        above = item.get("mustRankAbove")
        questions.append(Question(item["id"], item["kind"], tuple(expected), above if isinstance(above, str) else None))
    return questions


def parse_run(raw: Any) -> tuple[dict[str, list[str]], dict[str, Any]]:
    """Returns the ranked names by question id and the run's own summary block (citations, leaks, latency)."""
    if not isinstance(raw, dict) or not isinstance(raw.get("questions"), list):
        raise EvalError("the run file needs a questions list")
    ranked: dict[str, list[str]] = {}
    for row in raw["questions"]:
        names = row.get("ranked", row.get("top5")) if isinstance(row, dict) else None
        if not isinstance(row, dict) or not isinstance(row.get("id"), str) or not isinstance(names, list):
            raise EvalError(f"a run row needs an id and a ranked list: {row!r}")
        ranked[row["id"]] = [str(name) for name in names]
    summary = raw.get("metrics") if isinstance(raw.get("metrics"), dict) else {}
    return ranked, summary


def dcg(gains: Sequence[int]) -> float:
    return sum(gain / math.log2(position + 2) for position, gain in enumerate(gains))


def ndcg_at(ranked: Sequence[str], relevant: frozenset[str], k: int) -> float:
    gains = [1 if name in relevant else 0 for name in ranked[:k]]
    ideal = dcg([1] * min(len(relevant), k))
    return dcg(gains) / ideal if ideal else 0.0


def reciprocal_rank(ranked: Sequence[str], relevant: frozenset[str]) -> float:
    for position, name in enumerate(ranked, start=1):
        if name in relevant:
            return 1.0 / position
    return 0.0


def mean(values: Sequence[float]) -> float:
    return sum(values) / len(values) if values else 0.0


def compute(gold: Sequence[Question], ranked: dict[str, list[str]], summary: dict[str, Any]) -> dict[str, float]:
    judged = [q for q in gold if q.kind in RELEVANCE_KINDS and q.expected and q.id in ranked]
    metrics: dict[str, float] = {"questions": float(len(judged))}
    for k in KS:
        recalls, hits, ndcgs = [], [], []
        for q in judged:
            relevant = frozenset(q.expected)
            top = ranked[q.id][:k]
            found = relevant.intersection(top)
            recalls.append(len(found) / len(relevant))
            hits.append(1.0 if found else 0.0)
            ndcgs.append(ndcg_at(ranked[q.id], relevant, k))
        metrics[f"recall@{k}"] = mean(recalls)
        metrics[f"hit_rate@{k}"] = mean(hits)
        metrics[f"ndcg@{k}"] = mean(ndcgs)
    metrics["mrr"] = mean([reciprocal_rank(ranked[q.id], frozenset(q.expected)) for q in judged])
    pairs = [q for q in gold if q.kind == "hard-negative" and q.expected and q.must_rank_above and q.id in ranked]
    correct = 0
    for q in pairs:
        names = ranked[q.id]
        first = names.index(q.expected[0]) if q.expected[0] in names else -1
        other = names.index(q.must_rank_above) if q.must_rank_above in names else -1
        correct += 1 if first >= 0 and (other < 0 or first < other) else 0
    if pairs:
        metrics["hard_negative_accuracy"] = correct / len(pairs)
    run_keys = (("invalid_citations", "invalidCitations"), ("restricted_leaks", "restrictedLeaks"),
                ("latency_ms_median", "latencyMsMedian"))
    for name, key in run_keys:
        value = summary.get(key)
        if isinstance(value, (int, float)):
            metrics[name] = float(value)
    return metrics


def regressions(baseline: dict[str, float], current: dict[str, float]) -> list[str]:
    problems: list[str] = []
    for name in HIGHER_IS_BETTER:
        if name in baseline and name in current and current[name] < baseline[name] - TOLERANCE:
            problems.append(f"{name} fell from {baseline[name]:.3f} to {current[name]:.3f}")
    for name in MUST_NOT_RISE:
        if name in baseline and name in current and current[name] > baseline[name]:
            problems.append(f"{name} rose from {baseline[name]:.0f} to {current[name]:.0f}")
    before, after = baseline.get("latency_ms_median"), current.get("latency_ms_median")
    if before and after and after > before * LATENCY_RATIO:
        problems.append(f"median latency rose from {before:.0f} ms to {after:.0f} ms")
    return problems


def table(metrics: dict[str, float]) -> str:
    return "\n".join(f"{name:<24}{value:>10.3f}" for name, value in sorted(metrics.items()))


def score(gold_path: Path, run_path: Path) -> dict[str, float]:
    ranked, summary = parse_run(load_json(run_path))
    return compute(parse_gold(load_json(gold_path)), ranked, summary)


def self_test() -> int:
    gold = parse_gold([
        {"id": "a", "kind": "answerable", "expected": ["x.md"]},
        {"id": "b", "kind": "answerable", "expected": ["y.md", "z.md"]},
        {"id": "c", "kind": "hard-negative", "expected": ["p.md"], "mustRankAbove": "q.md"},
        {"id": "d", "kind": "unanswerable"},
    ])
    ranked = {"a": ["x.md", "o.md"], "b": ["o.md", "z.md", "y.md"], "c": ["p.md", "q.md"], "d": []}
    metrics = compute(gold, ranked, {"invalidCitations": 0, "restrictedLeaks": 0, "latencyMsMedian": 100})
    checks = [
        metrics["questions"] == 2.0,
        metrics["hit_rate@1"] == 0.5,
        metrics["hit_rate@3"] == 1.0,
        abs(metrics["mrr"] - 0.75) < 1e-9,
        metrics["recall@3"] == 1.0,
        metrics["recall@1"] == 0.5,
        abs(metrics["ndcg@3"] - mean([1.0, dcg([0, 1, 1]) / dcg([1, 1])])) < 1e-9,
        metrics["hard_negative_accuracy"] == 1.0,
    ]
    worse = dict(metrics, **{"mrr": 0.5, "restricted_leaks": 1.0, "latency_ms_median": 200.0})
    flagged = regressions(metrics, worse)
    checks += [
        regressions(metrics, metrics) == [],
        len(flagged) == 3,
        regressions(metrics, dict(metrics, mrr=metrics["mrr"] - 0.01)) == [],
        compute(gold, {}, {})["questions"] == 0.0,
    ]
    for number, passed in enumerate(checks, start=1):
        emit(f"check {number}: {'ok' if passed else 'FAILED'}")
    return 0 if all(checks) else 1


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--self-test", action="store_true", help="check the metric code on a small fixture")
    commands = parser.add_subparsers(dest="command")
    for name in ("report", "baseline", "compare"):
        sub = commands.add_parser(name)
        sub.add_argument("--gold", type=Path, required=True)
        sub.add_argument("--run", type=Path, required=True)
        if name == "baseline":
            sub.add_argument("--out", type=Path, required=True)
        if name == "compare":
            sub.add_argument("--baseline", type=Path, required=True)
    args = parser.parse_args(argv)
    if args.self_test:
        return self_test()
    if args.command is None:
        emit(parser.format_usage(), sys.stderr)
        return 2
    try:
        metrics = score(args.gold, args.run)
        if args.command == "report":
            emit(table(metrics))
            return 0
        if args.command == "baseline":
            args.out.write_text(json.dumps(metrics, indent=2, sort_keys=True) + "\n", encoding="utf-8")
            emit(f"baseline saved to {args.out}\n{table(metrics)}")
            return 0
        saved = load_json(args.baseline)
        if not isinstance(saved, dict):
            raise EvalError("the baseline file must be an object of metrics")
        problems = regressions({str(k): float(v) for k, v in saved.items()}, metrics)
    except EvalError as error:
        emit(f"error: {error}", sys.stderr)
        return 2
    emit(table(metrics))
    for problem in problems:
        emit(f"REGRESSION: {problem}", sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
