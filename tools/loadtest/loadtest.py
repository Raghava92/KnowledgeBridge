"""Load test for a running KnowledgeBridge (standard library only).

Signs in, optionally seeds N synthetic notes, then sends questions from many simulated people at once and reports
latency percentiles (p50, p95, p99), errors and throughput, per mode. The report is written as JSON.

Credentials come only from the environment, never from the command line or this file:
    KB_LOADTEST_EMAIL and KB_LOADTEST_SECRET (the account's sign-in secret; an administrator when --seed is used)

Examples:
    python -I tools/loadtest/loadtest.py --base http://127.0.0.1:8080 --users 50 --questions 500 --mode search
    python -I tools/loadtest/loadtest.py --base http://127.0.0.1:8080 --seed 10000 --users 20 --questions 200 --mode synthesis
"""

from __future__ import annotations

import argparse
import http.cookiejar
import json
import os
import random
import statistics
import sys
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from typing import Any

QUESTIONS = [
    "How many days of annual leave does a senior employee get?",
    "What is the hotel limit per night in North America?",
    "When does the database migration finish?",
    "Where do damaged inbound pallets go?",
    "How long are security logs kept?",
    "How fast must we respond to a SEV1 incident?",
    "What is the refund window?",
    "Which export formats are available on all plans?",
]
TOPICS = ["travel", "security", "warehouse", "pricing", "onboarding", "incidents", "leave", "vendors", "contracts", "training"]
SIGN_IN_PATH = "/api/session/login"


class Client:
    """One signed-in browser-like session: cookies plus the CSRF header Spring Security expects."""

    def __init__(self, base: str) -> None:
        self.base = base.rstrip("/")
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def _csrf(self) -> str | None:
        for cookie in self.jar:
            if cookie.name == "XSRF-TOKEN":
                return urllib.request.unquote(cookie.value)
        return None

    def request(self, method: str, path: str, body: Any | None = None, timeout: float = 180) -> tuple[int, Any]:
        """Sends one JSON request; returns (status, parsed body or None)."""
        data = None if body is None else json.dumps(body).encode("utf-8")
        req = urllib.request.Request(self.base + path, data=data, method=method)
        req.add_header("Accept", "application/json")
        if data is not None:
            req.add_header("Content-Type", "application/json")
        token = self._csrf()
        if token and method != "GET":
            req.add_header("X-XSRF-TOKEN", token)
        try:
            with self.opener.open(req, timeout=timeout) as response:
                raw = response.read()
                return response.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as error:
            return error.code, None

    def sign_in(self) -> None:
        """Gets the CSRF cookie, then signs in with the account from the environment; exits on failure."""
        self.request("GET", "/api/session")
        body = {"email": os.environ.get("KB_LOADTEST_EMAIL", "")}
        body["password"] = os.environ.get("KB_LOADTEST_SECRET", "")
        status, _ = self.request("POST", SIGN_IN_PATH, body)
        if status != 200:
            raise SystemExit(f"sign-in failed with HTTP {status}")


def percentile(values: list[float], p: float) -> float:
    """The p-th percentile (0-100) by nearest rank; 0 for no values."""
    if not values:
        return 0.0
    ordered = sorted(values)
    k = max(0, min(len(ordered) - 1, int(round(p / 100 * len(ordered) + 0.5)) - 1))
    return round(ordered[k], 1)


def seed(client: Client, count: int, workers: int) -> int:
    """Creates synthetic notes in kb-all; returns how many were created."""
    created = 0
    lock = threading.Lock()

    def one(i: int) -> None:
        nonlocal created
        topic = TOPICS[i % len(TOPICS)]
        note = {
            "title": f"Load test note {i} about {topic}",
            "content": f"# {topic.title()} note {i}\n\nThis synthetic note {i} records {topic} rule number {i % 97}. "
                       f"The owner of {topic} item {i} is team {i % 13}. Review date {2026 - i % 3}-0{1 + i % 9}-15.",
            "group": "kb-all",
        }
        status, _ = client.request("POST", "/api/knowledge", note, timeout=60)
        if status in (200, 201):
            with lock:
                created += 1

    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(one, range(count)))
    return created


def run(sessions: list[Client], questions: int, mode: str) -> dict[str, Any]:
    """Sends `questions` questions spread over the signed-in sessions at once; returns the measurements."""
    latencies: list[float] = []
    errors: dict[str, int] = {}
    lock = threading.Lock()
    users = len(sessions)

    def one(i: int) -> None:
        client = sessions[i % users]
        question = random.choice(QUESTIONS)
        started = time.perf_counter()
        status, _ = client.request("POST", "/api/query", {"question": question, "mode": mode, "entitySearch": False})
        elapsed = (time.perf_counter() - started) * 1000
        with lock:
            if status == 200:
                latencies.append(elapsed)
            else:
                errors[str(status)] = errors.get(str(status), 0) + 1

    wall = time.perf_counter()
    with ThreadPoolExecutor(max_workers=users) as pool:
        list(pool.map(one, range(questions)))
    wall = time.perf_counter() - wall
    return {
        "mode": mode, "users": users, "questions": questions, "ok": len(latencies), "errors": errors,
        "error_rate": round(sum(errors.values()) / max(1, questions), 4),
        "throughput_per_s": round(len(latencies) / wall, 2) if wall else 0,
        "p50_ms": percentile(latencies, 50), "p95_ms": percentile(latencies, 95), "p99_ms": percentile(latencies, 99),
        "mean_ms": round(statistics.fmean(latencies), 1) if latencies else 0, "wall_s": round(wall, 1),
    }


def main(argv: list[str]) -> int:
    """Parses arguments, signs in, seeds if asked, runs the load and writes the report."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base", default="http://127.0.0.1:8080")
    parser.add_argument("--users", type=int, default=20)
    parser.add_argument("--questions", type=int, default=200)
    parser.add_argument("--mode", choices=["search", "synthesis"], default="search")
    parser.add_argument("--seed", type=int, default=0, help="create this many synthetic notes first")
    parser.add_argument("--out", type=Path, default=Path("test-results") / f"loadtest-{date.today()}.json")
    args = parser.parse_args(argv)
    if not os.environ.get("KB_LOADTEST_EMAIL") or not os.environ.get("KB_LOADTEST_SECRET"):
        sys.stderr.write("Set KB_LOADTEST_EMAIL and KB_LOADTEST_SECRET in the environment.\n")
        return 2

    def signed_in() -> Client:
        client = Client(args.base)
        client.sign_in()
        return client

    report: dict[str, Any] = {"date": str(date.today()), "base": args.base}
    if args.seed > 0:
        report["seeded"] = seed(signed_in(), args.seed, workers=8)
    report["load"] = run([signed_in() for _ in range(max(1, args.users))], args.questions, args.mode)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=1), encoding="utf-8")
    sys.stdout.write(json.dumps(report["load"]) + "\n")
    return 0 if report["load"]["error_rate"] < 0.01 else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
