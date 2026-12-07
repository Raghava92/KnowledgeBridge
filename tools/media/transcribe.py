"""Local speech-to-text worker for KnowledgeBridge recordings.

Called by LocalTranscriber.java with a 16 kHz mono WAV made by ffmpeg. Prints one JSON object per line on stdout:
  {"language": "en", "duration": 123.4}          once, before the segments
  {"start": 1.2, "end": 4.5, "text": "..."}      one per speech segment, in order
  {"error": "engine_missing"}                    instead, when the engine cannot run
Nothing else is printed on stdout. Audio never leaves this machine.

Install once:  python -m pip install faster-whisper==1.1.1
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any


def emit(payload: dict[str, Any]) -> None:
    """Writes one JSON line and flushes, so the caller can show progress while the engine runs."""
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def parse_args(argv: list[str]) -> argparse.Namespace:
    """Reads the command line; every value comes from MediaProperties on the Java side."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--model", default="small")
    parser.add_argument("--device", default="cpu", choices=["cpu", "cuda", "auto"])
    parser.add_argument("--language", default=None)
    # Greedy decoding (beam 1) on 4 threads measured twice as fast as beam 5 on a 4-core laptop, with the same words
    # (2-minute clip: 31 s against 64 s); more threads than cores was slower and starved the rest of the machine.
    parser.add_argument("--beam-size", type=int, default=env_int("KB_WHISPER_BEAM", 1, 1, 10))
    parser.add_argument("--threads", type=int, default=env_int("KB_WHISPER_THREADS", 4, 1, 64))
    return parser.parse_args(argv)


def env_int(name: str, default: int, low: int, high: int) -> int:
    """An integer setting from the environment, kept within [low, high]; anything unreadable gives the default."""
    try:
        return min(high, max(low, int(os.environ.get(name, default))))
    except ValueError:
        return default


def lower_priority() -> None:
    """Runs the engine below normal priority, so the server and the people using it stay responsive meanwhile."""
    if hasattr(os, "nice"):
        try:
            os.nice(10)
        except OSError:
            pass


def load_wav(path: Path) -> Any:
    """Reads the 16 kHz mono 16-bit WAV that ffmpeg wrote as float32 samples in [-1, 1].

    faster-whisper's own decoder goes through PyAV, whose newer releases changed av.open(); reading the WAV here
    avoids that dependency. Raises ValueError when the file is not 16 kHz mono 16-bit PCM.
    """
    import wave

    import numpy as np

    with wave.open(str(path), "rb") as audio:
        if audio.getframerate() != 16000 or audio.getnchannels() != 1 or audio.getsampwidth() != 2:
            raise ValueError("expected 16 kHz mono 16-bit PCM")
        frames = audio.readframes(audio.getnframes())
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0


def main(argv: list[str]) -> int:
    """Transcribes one file. Returns 0 on success, 2 when the engine is missing, 3 when the input cannot be read."""
    args = parse_args(argv)
    if not args.input.is_file():
        emit({"error": "unreadable_media"})
        return 3
    try:
        from faster_whisper import WhisperModel  # imported here so a missing engine is reported, not a traceback
    except ImportError:
        emit({"error": "engine_missing"})
        return 2

    try:
        samples = load_wav(args.input)
    except (ValueError, EOFError, OSError):
        emit({"error": "unreadable_media"})
        return 3
    lower_priority()
    compute_type = "int8" if args.device == "cpu" else "default"
    model = WhisperModel(args.model, device=args.device, compute_type=compute_type, cpu_threads=args.threads)
    segments, info = model.transcribe(
        samples,
        language=args.language or None,
        beam_size=args.beam_size,
        vad_filter=True,
    )
    emit({"language": info.language, "duration": round(float(info.duration), 3)})
    for segment in segments:
        text = segment.text.strip()
        if text:
            emit({"start": round(float(segment.start), 3), "end": round(float(segment.end), 3), "text": text})
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
