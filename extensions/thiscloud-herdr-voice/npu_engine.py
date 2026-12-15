"""Whisper on the Intel NPU (OpenVINO GenAI) behind the stream contract of asr_engine.py.

Partial passes use a small model and commit/final passes a larger one, both greedy on the same
NPU. Imports of openvino_genai happen only in load_npu(), so tests and the CUDA engine never load it.
"""
import threading
import time
from array import array
from pathlib import Path

from asr_engine import PARTIAL_BEAM, RATE, Segment, WhisperEngine

MAX_UTTERANCE_SECONDS = 8.0  # the NPU serializes both models: short lines keep the partial cadence
PAUSE_SECONDS = 1.0  # dictation hesitations must not close the line (shared stream: 0.7 s)
MAX_NEW_TOKENS = 128
PARTIAL_MODEL, COMMIT_MODEL = 'whisper-small-int8', 'whisper-large-v3-turbo-int8'
PARTIAL_CACHE, COMMIT_CACHE = 'NPU-small-int8', 'NPU-turbo-int8'


class Pipeline:
    """A WhisperPipeline configured for greedy Spanish transcription."""

    def __init__(self, pipe):
        self.pipe = pipe
        self.config = pipe.get_generation_config()
        self.config.language = '<|es|>'
        self.config.task = 'transcribe'
        self.config.return_timestamps = False
        self.config.max_new_tokens = MAX_NEW_TOKENS
        self.config.num_beams = 1  # beam search fails on genai 2026.4.1

    def transcribe(self, samples):
        return str(self.pipe.generate(samples.tolist(), self.config).texts[0]).strip()


class NpuEngine(WhisperEngine):
    max_utterance = MAX_UTTERANCE_SECONDS
    pause = PAUSE_SECONDS

    def __init__(self, partial, commit=None, load_stats=None, commit_loader=None):
        self.partial = Pipeline(partial)
        self.commit = Pipeline(commit) if commit is not None else None
        self.load_stats = dict(load_stats or {})  # timings and cache hit/miss only, for local telemetry
        self._state_lock = threading.Lock()
        self._closed = False
        self._commit_error = None
        self._commit_ready = threading.Event()
        self._commit_thread = None
        self._warmup_pipeline(self.partial, 'partial')
        if self.commit is not None:
            self._warmup_pipeline(self.commit, 'commit')
            self._commit_ready.set()
        elif commit_loader is not None:
            self._commit_thread = threading.Thread(target=self._load_commit_bg, args=(commit_loader,), daemon=True)
            self._commit_thread.start()
        else:
            self._commit_ready.set()

    def _warmup_pipeline(self, pipeline, phase):
        if self.load_stats.get(f'{phase}_cache') == 'hit':
            self.load_stats = {**self.load_stats, f'{phase}_warmup_s': 0.0}
            return
        quiet = array('f', [0.0] * RATE)
        began = time.monotonic()
        pipeline.transcribe(quiet)  # the first pass compiles/loads the blobs on the NPU
        self.load_stats = {**self.load_stats, f'{phase}_warmup_s': round(time.monotonic() - began, 2)}

    def _load_commit_bg(self, loader):
        try:
            pipe, stats = loader()
            if self._closed:
                return
            self.load_stats = {**self.load_stats, **stats}
            pipeline = Pipeline(pipe)
            self._warmup_pipeline(pipeline, 'commit')
            with self._state_lock:
                if not self._closed:
                    self.commit = pipeline
        except Exception as error:
            self._commit_error = error
        finally:
            self._commit_ready.set()

    def wait_background(self, timeout=None):
        if self._commit_thread is not None:
            self._commit_thread.join(timeout=timeout)
        return self._commit_ready.is_set()

    def transcribe(self, samples, beam):
        if beam == PARTIAL_BEAM:
            return [Segment(self.partial.transcribe(samples))]
        self._commit_ready.wait()
        if self._commit_error is not None:
            raise self._commit_error
        if self.commit is None:
            raise RuntimeError('Commit pipeline unavailable')
        return [Segment(self.commit.transcribe(samples))]

    def close(self):
        with self._state_lock:
            self._closed = True
            self.partial = self.commit = None


def blob_count(directory):
    return len(list(Path(directory).glob('*.blob')))


def _load_pipeline(openvino_genai, path, cache_dir, phase):
    before = blob_count(cache_dir)
    began = time.monotonic()
    pipe = openvino_genai.WhisperPipeline(str(path), 'NPU', CACHE_DIR=str(cache_dir))
    stats = {
        f'{phase}_load_s': round(time.monotonic() - began, 2),
        f'{phase}_cache': 'hit' if before and blob_count(cache_dir) == before else 'miss',
    }
    return pipe, stats


def load_npu(models):
    models = Path(models)
    partial_path, commit_path = models / PARTIAL_MODEL, models / COMMIT_MODEL
    if not partial_path.is_dir() or not commit_path.is_dir():
        raise ValueError('Missing predownloaded model')
    cache = models.parent / 'cache'
    stats = {}
    began = time.monotonic()
    import openvino_genai
    stats['import_s'] = round(time.monotonic() - began, 2)
    partial_pipe, partial_stats = _load_pipeline(openvino_genai, partial_path, cache / PARTIAL_CACHE, 'partial')
    stats.update(partial_stats)

    def load_commit():
        return _load_pipeline(openvino_genai, commit_path, cache / COMMIT_CACHE, 'commit')

    return NpuEngine(partial_pipe, load_stats=stats, commit_loader=load_commit)
