"""NVIDIA Parakeet TDT 0.6B v3 (int8 via sherpa-onnx on CPU) behind the stream contract of asr_engine.py.

Imports of sherpa_onnx happen only in load_parakeet(), so tests and other engines never load it.
"""
import os
import time
from pathlib import Path

from asr_engine import RATE, Segment, WhisperEngine

MAX_UTTERANCE_SECONDS = 8.0  # short rolling window keeps partials ~87-250 ms and STOP ~250 ms
PAUSE_SECONDS = 1.0  # dictation hesitations must not close the line (shared stream: 0.7 s)
DEFAULT_THREADS = 4
REQUIRED_FILES = ('encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt')


def _parse_threads(environ):
    raw = (environ or {}).get('PI_VOICE_PARAKEET_THREADS', '')
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return DEFAULT_THREADS
    return value if value > 0 else DEFAULT_THREADS


class ParakeetEngine(WhisperEngine):
    max_utterance = MAX_UTTERANCE_SECONDS
    pause = PAUSE_SECONDS

    def __init__(self, recognizer, load_stats=None):
        self.recognizer = recognizer
        self.load_stats = dict(load_stats or {})

    def transcribe(self, samples, beam):
        stream = self.recognizer.create_stream()
        stream.accept_waveform(RATE, self.to_audio(samples))
        self.recognizer.decode_stream(stream)
        return [Segment(str(stream.result.text).strip())]

    def close(self):
        self.recognizer = None


def load_parakeet(model_dir, environ=None):
    model_dir = Path(model_dir)
    if not model_dir.is_dir() or any(not (model_dir / name).is_file() for name in REQUIRED_FILES):
        raise ValueError('Missing predownloaded model')
    env = os.environ if environ is None else environ
    stats = {}
    began = time.monotonic()
    import sherpa_onnx
    stats['import_s'] = round(time.monotonic() - began, 2)
    began = time.monotonic()
    recognizer = sherpa_onnx.OfflineRecognizer.from_transducer(
        encoder=str(model_dir / 'encoder.int8.onnx'),
        decoder=str(model_dir / 'decoder.int8.onnx'),
        joiner=str(model_dir / 'joiner.int8.onnx'),
        tokens=str(model_dir / 'tokens.txt'),
        num_threads=_parse_threads(env),
        provider='cpu',
        model_type='nemo_transducer',
    )
    stats['load_s'] = round(time.monotonic() - began, 2)
    return ParakeetEngine(recognizer, load_stats=stats)
