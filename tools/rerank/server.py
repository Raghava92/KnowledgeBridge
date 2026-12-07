"""Local cross-encoder reranker for KnowledgeBridge (127.0.0.1 only).

Scores (question, passage) pairs with cross-encoder/ms-marco-MiniLM-L-6-v2 (22M parameters, English) through
onnxruntime: about 100 MB of memory, no PyTorch. Runs in the transcription environment tools/media/.venv, which already
has onnxruntime, tokenizers and huggingface-hub. Started and stopped by the backend (LocalReranker.java).

  POST /rerank  {"query": "...", "passages": ["...", ...]}  ->  {"scores": [float, ...]}   (higher is more relevant)
  GET  /health  ->  {"ready": true|false, "model": "..."}

Run alone: python server.py --port 8766     Check: python server.py --self-test
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

MODEL = "cross-encoder/ms-marco-MiniLM-L-6-v2"
MAX_PASSAGES = 50
MAX_CHARS = 2000
MAX_BODY = 2 * 1024 * 1024
MAX_TOKENS = 256
log = logging.getLogger("rerank")


class Reranker:
    """Loads the tokenizer and ONNX model on first use; one session, calls serialised."""

    def __init__(self, model: str) -> None:
        self.model = model
        self._session: Any = None
        self._tokenizer: Any = None
        self._lock = threading.Lock()

    def ready(self) -> bool:
        """True once the model is loaded."""
        return self._session is not None

    def _load(self) -> None:
        if self._session is not None:
            return
        import onnxruntime
        from huggingface_hub import hf_hub_download
        from tokenizers import Tokenizer

        tokenizer = Tokenizer.from_file(hf_hub_download(self.model, "tokenizer.json"))
        tokenizer.enable_truncation(max_length=MAX_TOKENS)
        tokenizer.enable_padding()
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = 2
        self._session = onnxruntime.InferenceSession(hf_hub_download(self.model, "onnx/model.onnx"), options,
                                                     providers=["CPUExecutionProvider"])
        self._tokenizer = tokenizer

    def score(self, query: str, passages: list[str]) -> list[float]:
        """One relevance logit per passage, in the order given."""
        import numpy as np

        with self._lock:
            self._load()
            encoded = self._tokenizer.encode_batch([(query, p) for p in passages])
            feeds = {
                "input_ids": np.array([e.ids for e in encoded], dtype=np.int64),
                "attention_mask": np.array([e.attention_mask for e in encoded], dtype=np.int64),
                "token_type_ids": np.array([e.type_ids for e in encoded], dtype=np.int64),
            }
            names = {i.name for i in self._session.get_inputs()}
            logits = self._session.run(None, {k: v for k, v in feeds.items() if k in names})[0]
        return [round(float(row[0]), 5) for row in logits]


def handler_for(reranker: Reranker) -> type[BaseHTTPRequestHandler]:
    """The HTTP handler bound to one reranker."""

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # questions are company data: no request logging
            return

        def _send(self, status: int, payload: dict[str, Any]) -> None:
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            if self.path == "/health":
                self._send(200, {"ready": reranker.ready(), "model": reranker.model})
            else:
                self._send(404, {"error": "not_found"})

        def do_POST(self) -> None:
            if self.path != "/rerank":
                self._send(404, {"error": "not_found"})
                return
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length <= 0 or length > MAX_BODY:
                self._send(413, {"error": "too_large"})
                return
            try:
                request = json.loads(self.rfile.read(length))
                query = request.get("query")
                passages = request.get("passages")
                if not isinstance(query, str) or not query.strip() or not isinstance(passages, list):
                    raise ValueError("bad request")
                if not 0 < len(passages) <= MAX_PASSAGES or not all(isinstance(p, str) for p in passages):
                    raise ValueError("bad request")
            except (ValueError, json.JSONDecodeError):
                self._send(400, {"error": "bad_request"})
                return
            try:
                scores = reranker.score(query[:MAX_CHARS], [p[:MAX_CHARS] for p in passages])
            except Exception as error:  # the backend keeps its own order when scoring fails
                self._send(503, {"error": "model_failed", "detail": type(error).__name__})
                return
            self._send(200, {"scores": scores})

    return Handler


def self_test(reranker: Reranker) -> int:
    """The matching passage must outscore the unrelated one."""
    scores = reranker.score("When does the database migration finish?",
                            ["The database migration finishes on Friday.", "Lunch is served at noon in the canteen."])
    sys.stdout.write(json.dumps({"scores": scores, "ok": scores[0] > scores[1]}) + "\n")
    return 0 if scores[0] > scores[1] else 1


def main(argv: list[str]) -> int:
    """Serves on 127.0.0.1, or runs the self-test."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8766)
    parser.add_argument("--model", default=MODEL)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args(argv)
    reranker = Reranker(args.model)
    if args.self_test:
        return self_test(reranker)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), handler_for(reranker))
    log.info("listening on %s", args.port)
    server.serve_forever()
    return 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    sys.exit(main(sys.argv[1:]))
