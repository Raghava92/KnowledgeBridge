"""Client tests against a local HTTP server that plays the KnowledgeBridge API; no network or real token is used."""

from __future__ import annotations

import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Optional

from knowledgebridge import KnowledgeBridge, KnowledgeBridgeError

TOKEN = "kbp_test_only"


class FakeApi(BaseHTTPRequestHandler):
    """Answers the five API paths; any other token gets 401, and the question "busy" gets 429."""

    seen: list[dict[str, Any]] = []

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002 - signature fixed by the base class
        return

    def _send(self, status: int, body: dict[str, Any], headers: Optional[dict[str, str]] = None) -> None:
        payload = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(payload)

    def _authorised(self) -> bool:
        if self.headers.get("Authorization") == "Bearer " + TOKEN:
            return True
        self._send(401, {"error": "unauthorized"})
        return False

    def do_GET(self) -> None:  # noqa: N802 - name fixed by the base class
        FakeApi.seen.append({"method": "GET", "path": self.path})
        if not self._authorised():
            return
        if self.path.startswith("/api/v1/search?"):
            self._send(200, {"results": [{"id": "a", "title": "HR handbook", "passages": ["25 days."]}]})
        elif self.path == "/api/v1/items/x%2Fy":
            self._send(200, {"id": "x/y", "title": "T", "markdown": "# T", "truncated": False})
        elif self.path == "/api/v1/folders":
            self._send(200, {"folders": [{"id": "f", "name": "Policies", "items": 4, "parentId": None}]})
        elif self.path == "/api/v1/me":
            self._send(200, {"id": 7, "name": "Dev Person", "email": "dev@example.com", "role": "user"})
        else:
            self._send(404, {"error": "not-found"})

    def do_POST(self) -> None:  # noqa: N802 - name fixed by the base class
        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length) or b"{}")
        FakeApi.seen.append({"method": "POST", "path": self.path, "body": body, "type": self.headers.get("Content-Type")})
        if not self._authorised():
            return
        if body.get("question") == "busy":
            self._send(429, {"error": "rate-limited"}, {"Retry-After": "12"})
            return
        self._send(200, {"kind": "answer", "answer": "25 days.",
                         "citations": [{"itemId": "a", "title": "HR handbook", "quote": "25 days", "locator": None}]})


class ClientTest(unittest.TestCase):
    server: ThreadingHTTPServer
    base: str

    @classmethod
    def setUpClass(cls) -> None:
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), FakeApi)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.base = "http://127.0.0.1:%d/" % cls.server.server_address[1]

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self) -> None:
        FakeApi.seen.clear()
        self.kb = KnowledgeBridge(self.base, TOKEN, timeout=5)

    def test_ask_posts_json_and_parses_citations(self) -> None:
        answer = self.kb.ask("Leave?")
        self.assertEqual(answer.answer, "25 days.")
        self.assertEqual(answer.citations[0].title, "HR handbook")
        self.assertEqual(FakeApi.seen[0]["body"], {"question": "Leave?"})
        self.assertEqual(FakeApi.seen[0]["type"], "application/json")

    def test_reads_search_item_folders_and_me(self) -> None:
        self.assertEqual(self.kb.search("leave days", 3)[0].passages, ["25 days."])
        self.assertEqual(FakeApi.seen[0]["path"], "/api/v1/search?q=leave+days&limit=3")
        self.assertEqual(self.kb.item("x/y").markdown, "# T")
        self.assertEqual(self.kb.folders()[0].items, 4)
        owner = self.kb.me()
        self.assertEqual((owner.id, owner.email, owner.role), (7, "dev@example.com", "user"))

    def test_rate_limit_and_bad_token_raise_errors(self) -> None:
        with self.assertRaises(KnowledgeBridgeError) as limited:
            self.kb.ask("busy")
        self.assertEqual((limited.exception.status, limited.exception.code, limited.exception.retry_after), (429, "rate-limited", 12))
        with self.assertRaises(KnowledgeBridgeError) as denied:
            KnowledgeBridge(self.base, "kbp_wrong").me()
        self.assertEqual((denied.exception.status, denied.exception.code), (401, "unauthorized"))

    def test_unreachable_server_raises_error(self) -> None:
        with self.assertRaises(KnowledgeBridgeError) as failed:
            KnowledgeBridge("http://127.0.0.1:1", TOKEN, timeout=2).folders()
        self.assertEqual(failed.exception.status, 0)
        # A refused port fails at once on Linux and macOS; Windows retries the connection until the timeout.
        self.assertIn(failed.exception.code, ("unreachable", "timeout"))

    def test_address_and_token_are_required(self) -> None:
        with self.assertRaises(ValueError):
            KnowledgeBridge("", TOKEN)
        with self.assertRaises(ValueError):
            KnowledgeBridge(self.base, "")


if __name__ == "__main__":
    unittest.main()
