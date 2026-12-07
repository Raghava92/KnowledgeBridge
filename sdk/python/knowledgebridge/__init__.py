"""KnowledgeBridge SDK for Python 3.9+: a small, dependency-free client for the REST API in docs/api/openapi.yaml.

Every call acts as the owner of the personal access token. Read the token from an environment variable; never hard-code it.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Optional

__all__ = ["KnowledgeBridge", "KnowledgeBridgeError", "Answer", "Citation", "SearchHit", "Item", "Folder", "Owner"]
__version__ = "0.1.0"


class KnowledgeBridgeError(Exception):
    """A refused call: ``status`` is the HTTP status, ``code`` the API's error code, ``retry_after`` seconds for 429."""

    def __init__(self, status: int, code: str, retry_after: Optional[int] = None) -> None:
        super().__init__(f"KnowledgeBridge API error {status}: {code}")
        self.status = status
        self.code = code
        self.retry_after = retry_after


@dataclass(frozen=True)
class Citation:
    item_id: str
    title: str
    quote: str
    locator: Optional[str] = None


@dataclass(frozen=True)
class Answer:
    kind: str
    answer: str
    citations: list[Citation] = field(default_factory=list)


@dataclass(frozen=True)
class SearchHit:
    id: str
    title: str
    passages: list[str]


@dataclass(frozen=True)
class Item:
    id: str
    title: str
    markdown: str
    truncated: bool


@dataclass(frozen=True)
class Folder:
    id: str
    name: str
    items: int
    parent_id: Optional[str] = None


@dataclass(frozen=True)
class Owner:
    """The person a token acts as; every call sees only what this person can read."""

    id: int
    name: str
    email: str
    role: str


class KnowledgeBridge:
    """Client for one KnowledgeBridge server, such as ``KnowledgeBridge("https://kb.example.com", os.environ["KB_TOKEN"])``."""

    def __init__(self, base_url: str, token: str, timeout: float = 60.0) -> None:
        if not base_url:
            raise ValueError("base_url is required")
        if not token:
            raise ValueError("token is required")
        self._base = base_url.rstrip("/")
        self._token = token
        self._timeout = timeout

    def ask(self, question: str) -> Answer:
        """A cited answer; ``kind == "gap"`` means the knowledge base does not answer it."""
        data = self._call("POST", "/api/v1/ask", {"question": question})
        citations = [Citation(c["itemId"], c.get("title", ""), c["quote"], c.get("locator")) for c in data.get("citations", [])]
        return Answer(data["kind"], data.get("answer", ""), citations)

    def search(self, query: str, limit: int = 5) -> list[SearchHit]:
        """Passages that answer ``query``, best first (1 to 10)."""
        params = urllib.parse.urlencode({"q": query, "limit": limit})
        data = self._call("GET", "/api/v1/search?" + params)
        return [SearchHit(hit["id"], hit["title"], list(hit.get("passages", []))) for hit in data.get("results", [])]

    def item(self, item_id: str) -> Item:
        """One item as Markdown."""
        data = self._call("GET", "/api/v1/items/" + urllib.parse.quote(item_id, safe=""))
        return Item(data["id"], data["title"], data["markdown"], bool(data.get("truncated", False)))

    def folders(self) -> list[Folder]:
        """Folders that hold knowledge the token owner can read."""
        data = self._call("GET", "/api/v1/folders")
        return [Folder(f["id"], f["name"], int(f["items"]), f.get("parentId")) for f in data.get("folders", [])]

    def me(self) -> Owner:
        """The token's owner; a quick way to check that the address and token work."""
        data = self._call("GET", "/api/v1/me")
        return Owner(int(data["id"]), data["name"], data["email"], data["role"])

    def _call(self, method: str, path: str, body: Optional[dict[str, Any]] = None) -> dict[str, Any]:
        headers = {"Authorization": "Bearer " + self._token, "Accept": "application/json"}
        payload = None
        if body is not None:
            payload = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(self._base + path, data=payload, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=self._timeout) as response:
                return json.loads(response.read().decode("utf-8") or "{}")
        except urllib.error.HTTPError as error:
            try:
                code = json.loads(error.read().decode("utf-8") or "{}").get("error", "error")
            except ValueError:
                code = "error"
            retry = error.headers.get("Retry-After") if error.headers else None
            raise KnowledgeBridgeError(error.code, code, int(retry) if retry and retry.isdigit() else None) from error
        except (TimeoutError, urllib.error.URLError) as error:
            reason = getattr(error, "reason", error)
            raise KnowledgeBridgeError(0, "timeout" if isinstance(reason, TimeoutError) else "unreachable") from error
