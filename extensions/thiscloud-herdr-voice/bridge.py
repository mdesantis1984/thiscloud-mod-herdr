"""Offline stdio bridge; the engine factory is only imported by main()."""
import base64
import json
import math
import os
import struct
import sys
import threading
from pathlib import Path

MAX_LINE = 65536
MAX_TAKE_SECONDS = 900  # 15 minutes per dictation take
DEFAULT_UPDATE_INTERVAL = 0.8
MIN_UPDATE_INTERVAL = 0.25
MAX_UPDATE_INTERVAL = 3.0
OUTPUT_LOCK = threading.Lock()  # Engine workers emit partials from their own thread.


def resolve_update_interval(environ=None):
    env = environ if environ is not None else os.environ
    raw = env.get('PI_VOICE_UPDATE_INTERVAL', '')
    try:
        val = float(raw)
    except (TypeError, ValueError):
        return DEFAULT_UPDATE_INTERVAL
    if not math.isfinite(val) or val <= 0:
        return DEFAULT_UPDATE_INTERVAL
    return max(MIN_UPDATE_INTERVAL, min(MAX_UPDATE_INTERVAL, val))


class Bridge:
    def __init__(self, engine, emit, environ=None):
        self.engine, self.emit = engine, emit
        self.environ = environ if environ is not None else os.environ
        self.stream = None
        self.id = None
        self.samples = 0
        self.failed = False

    def event(self, event):
        if self.stream is None:
            return  # Late event of a discarded take.
        kind = type(event).__name__
        if kind == 'Error':
            self.failed = True
            self.emit({'id': self.id, 'kind': 'error'})
        elif kind in ('LineTextChanged', 'LineCompleted'):
            self.line(event.line, 'final' if kind == 'LineCompleted' else 'partial')

    def line(self, line, kind):
        self.emit({'id': self.id, 'kind': kind, 'line': str(line.line_id), 'text': line.text})

    def discard(self):
        stream, self.stream = self.stream, None
        if stream:
            stream.close()  # Cancellation deliberately avoids recognition/STOP.
        self.id = None

    def handle(self, message):
        op, take = message.get('op'), message.get('id')
        if op == 'SHUTDOWN':
            return False
        if not isinstance(take, str) or not 1 <= len(take) <= 64:
            raise ValueError('Invalid take')
        if op == 'START':
            self.discard()
            configure(self.engine, self.environ)
            self.id, self.samples, self.failed = take, 0, False
            self.stream = self.engine.create_stream(update_interval=resolve_update_interval(self.environ))
            self.stream.add_listener(self.event)
            self.stream.start()
            self.emit({'id': take, 'kind': 'started'})
        elif take != self.id:
            return True  # Late cancelled frames cannot affect a newer stream.
        elif op == 'AUDIO':
            raw = base64.b64decode(message['pcm'], validate=True)
            if not raw or len(raw) > 1024 or len(raw) % 2:
                raise ValueError('PCM frame limit')
            self.samples += len(raw) // 2
            if self.samples > 16000 * MAX_TAKE_SECONDS:
                raise ValueError('Duration limit')
            audio = [sample[0] / 32768.0 for sample in struct.iter_unpack('<h', raw)]
            self.stream.add_audio(audio, 16000)
            if self.failed:
                raise RuntimeError('Engine failed')
        elif op == 'STOP':
            result = self.stream.stop()
            if self.failed or result is None:
                raise RuntimeError('STOP failed')
            # Reconcile every line, including unchanged lines and final revisions.
            for line in result.lines:
                self.line(line, 'final')
            self.discard()
            self.emit({'id': take, 'kind': 'stopped'})
        elif op == 'CANCEL':
            self.discard()
            self.emit({'id': take, 'kind': 'cancelled'})
        else:
            raise ValueError('Unknown operation')
        return True


def emit_to(output, message):
    line = json.dumps(message, ensure_ascii=True, separators=(',', ':'))
    if len(line) > MAX_LINE:
        raise ValueError('Output line limit')
    with OUTPUT_LOCK:
        output.write(line + '\n')
        output.flush()


def serve(bridge, source, output):
    try:
        while True:
            line = source.readline(MAX_LINE + 2)
            if not line:
                break
            try:
                if len(line) > MAX_LINE or not line.endswith('\n'):
                    raise ValueError('Input line limit')
                message = json.loads(line)
                if not isinstance(message, dict):
                    raise ValueError('Expected object')
                if not bridge.handle(message):
                    break
            except Exception:
                # Never echo private audio, transcripts, arbitrary commands or traces.
                emit_to(output, {'id': bridge.id, 'kind': 'error'})
                bridge.discard()
                break  # Protocol errors are fatal, avoiding desynchronization.
    finally:
        bridge.discard()
        bridge.engine.close()


def moonshine_engine(model):
    from moonshine_voice.transcriber import Transcriber
    from moonshine_voice.moonshine_api import ModelArch
    if not model.is_dir():
        raise ValueError('Missing predownloaded model')
    return Transcriber(model, ModelArch.TINY_STREAMING)


class GpuUnavailable(RuntimeError):
    """No CUDA device: typically a kernel booted without its NVIDIA module."""


def cuda_devices():
    import ctranslate2
    return ctranslate2.get_cuda_device_count()


def whisper_engine(model):
    if not model.is_dir():
        raise ValueError('Missing predownloaded model')
    # Probe before loading: a missing driver must be reported as such, not as a generic load failure.
    if cuda_devices() < 1:
        raise GpuUnavailable()
    from asr_engine import load_whisper
    return load_whisper(model)


def npu_engine(model):
    if not model.is_dir():
        raise ValueError('Missing predownloaded model')
    from npu_engine import load_npu
    return load_npu(model)


def parakeet_engine(model):
    if not model.is_dir():
        raise ValueError('Missing predownloaded model')
    from parakeet_engine import load_parakeet
    return load_parakeet(model)


ENGINES = {
    'whisper': whisper_engine,
    'moonshine': moonshine_engine,
    'whisper-npu': npu_engine,
    'parakeet': parakeet_engine,
}


OOM_MARKERS = ('out of memory', 'cuda_error_out_of_memory', 'failed to allocate')


def out_of_memory(error):
    return isinstance(error, MemoryError) or any(marker in str(error).lower() for marker in OOM_MARKERS)


def resolve_replacements_paths(environ=None):
    """Return candidate replacement TSV paths in priority order (Thiscloud Mod Herdr native first)."""
    env = os.environ if environ is None else environ
    candidates = []
    def push(raw_path):
        if not raw_path:
            return
        p = Path(raw_path).expanduser()
        if p not in candidates:
            candidates.append(p)

    push(env.get('THISCLOUD_VOICE_REPLACEMENTS'))
    push(env.get('PI_VOICE_REPLACEMENTS'))
    herdr_home = env.get('HERDR_APP_HOME')
    home_dir = env.get('HOME')
    if herdr_home:
        push(Path(herdr_home) / 'data' / 'thiscloud-voice-replacements.tsv')
    elif home_dir:
        push(Path(home_dir) / '.config' / 'herdr-app' / 'data' / 'thiscloud-voice-replacements.tsv')
    # Optional legacy fallback (lower priority than native Herdr dictionary)
    if home_dir:
        push(Path(home_dir) / '.gentle-shell' / 'voice-replacements.tsv')
    return candidates


def configure(engine, environ=None):
    """Load/hot-reload replacement rules into ASR engines; a bad or missing file never blocks dictation."""
    if not hasattr(engine, 'replacements'):
        return  # Moonshine has no text polish.
    paths = resolve_replacements_paths(environ)
    sig = []
    existing = []
    for p in paths:
        try:
            st = p.stat()
            if p.is_file():
                sig.append((str(p), st.st_mtime_ns, st.st_size))
                existing.append(p)
        except OSError:
            sig.append((str(p), None, None))
    sig_tuple = tuple(sig)
    if getattr(engine, '_replacements_sig', None) == sig_tuple:
        return
    chunks = []
    for p in existing:
        try:
            chunks.append(p.read_text(encoding='utf-8'))
        except (OSError, UnicodeDecodeError):
            pass
    try:
        from postprocess import load_rules
        engine.replacements = load_rules('\n'.join(chunks)) if chunks else ()
        engine._replacements_sig = sig_tuple
    except Exception:
        pass


def main(argv=None, environ=None):
    argv, environ = sys.argv if argv is None else argv, os.environ if environ is None else environ
    try:
        name = argv[2] if len(argv) > 2 else environ.get('PI_VOICE_ENGINE', 'whisper')
        engine = ENGINES[name](Path(argv[1]))
    except GpuUnavailable:
        emit_to(sys.stdout, {'kind': 'error', 'reason': 'gpu-unavailable'})
        return 1
    except Exception as error:
        # Only the reason is reported, never the text of the error.
        emit_to(sys.stdout, {'kind': 'error', 'reason': 'out-of-memory'} if out_of_memory(error) else {'kind': 'error'})
        return 1
    configure(engine, environ)
    emit_to(sys.stdout, {'kind': 'ready'})
    serve(Bridge(engine, lambda m: emit_to(sys.stdout, m)), sys.stdin, sys.stdout)
    return 0


if __name__ == '__main__':
    sys.exit(main())
