"""faster-whisper pseudo-streaming engine behind the stream contract of bridge.py.

The bridge consumes ``create_stream(update_interval)`` -> stream with ``add_listener``,
``start``, ``add_audio``, ``stop`` and ``close``. Events are identified by class name
(LineTextChanged, LineCompleted, Error) and carry ``.line``.
"""
import math
import random
import re
import threading
from array import array
from collections import deque

from postprocess import polish

RATE = 16000
FRAME = 320  # 20 ms of audio per energy frame
SPEECH_RMS = 0.01  # speech threshold until the noise floor is known
MIN_SPEECH_RMS, MAX_SPEECH_RMS = 0.004, 0.03  # bounds of the adaptive threshold
NOISE_RATIO = 2.5  # speech must be this many times louder than the noise floor
NOISE_FRAMES, NOISE_MIN_FRAMES = 750, 25  # floor = 5th percentile of the last 15 s (needs 0.5 s)
MIN_VOICED_FRAMES = 5  # 100 ms of speech before the model is ever called
PAUSE_SECONDS = 0.7  # silence that commits the current line
MAX_UTTERANCE_SECONDS = 20.0  # cap of re-transcribed audio per pass
CUT_WINDOW_FRAMES = 250  # forced cut looks for the quietest frame in the last 5 s
CUT_MARGIN_FRAMES = 15  # ...but never in the last 0.3 s
PARTIAL_BEAM, FINAL_BEAM = 1, 5
HALLUCINATION = re.compile(r'amara\.org|subt[ií]tulos (realizados|por|de)|gracias por (ver|mirar|su atenci[oó]n)'
                           r'|suscr[ií]b[ea]te|\[[^\]]*m[uú]sica[^\]]*\]|♪', re.I)
MAX_CHARS_PER_SECOND = 25  # faster than anyone speaks: longer text is a decoder loop
MAX_REPEATS = 4  # a phrase repeated more often than this in a row is a decoder loop


class Line:
    def __init__(self, line_id, text):
        self.line_id, self.text = line_id, text


class _Event:
    def __init__(self, line=None):
        self.line = line


class LineTextChanged(_Event):
    pass


class LineCompleted(_Event):
    pass


class Error(_Event):
    pass


class Segment:
    """One recognized piece of text, with the confidence fields of the hallucination test."""

    def __init__(self, text, no_speech_prob=0.0, avg_logprob=0.0):
        self.text, self.no_speech_prob, self.avg_logprob = text, no_speech_prob, avg_logprob


class Result:
    def __init__(self, lines):
        self.lines = lines


def _words(text):
    return [re.sub(r'\W', '', word.lower()) for word in text.split()]


def collapse_repetition(text):
    """Collapse runs of more than MAX_REPEATS identical 1-4 word phrases into one occurrence."""
    words = text.split()
    keys = _words(text)
    for size in range(1, 5):
        i = 0
        while i + size <= len(words):
            count = 1
            while keys[i + count * size:i + (count + 1) * size] == keys[i:i + size]:
                count += 1
            if count > MAX_REPEATS:
                del words[i + size:i + count * size]
                del keys[i + size:i + count * size]
            i += 1
    return ' '.join(words)


def trim_overlap(previous, text):
    """Drop leading words of ``text`` that repeat the tail of ``previous`` (cut mid-word)."""
    before, words = _words(previous), text.split()
    for size in range(min(4, len(before), len(words)), 0, -1):
        if before[-size:] == _words(' '.join(words[:size])):
            return ' '.join(words[size:])
    return text


class WhisperStream:
    def __init__(self, engine, interval):
        self.engine, self.interval = engine, interval
        self.lock = threading.Lock()  # buffer state; add_audio holds it only briefly
        self.emit_lock = threading.Lock()  # closed check + listener call
        self.work = threading.Lock()  # one transcription pass at a time
        self.audio, self.energy = array('f'), []
        self.recent = deque(maxlen=NOISE_FRAMES)  # energies across lines, for the noise floor
        self.threshold = SPEECH_RMS
        self.dirty = False
        self.lines, self.next_id, self.shown, self.boundary = [], 1, '', None
        self.listener = None
        self.closed = self.failed = False
        self.wake = threading.Event()
        self.thread = None

    def add_listener(self, listener):
        self.listener = listener

    def start(self):
        self.thread = threading.Thread(target=self.run, daemon=True)
        self.thread.start()

    def run(self):
        while not self.wake.wait(self.interval):
            self.tick()

    def add_audio(self, samples, rate):
        if rate != RATE:
            raise ValueError('Unsupported sample rate')
        with self.lock:
            if self.closed:
                return
            self.audio.extend(samples)
            while (len(self.energy) + 1) * FRAME <= len(self.audio):
                frame = self.audio[len(self.energy) * FRAME:(len(self.energy) + 1) * FRAME]
                self.energy.append(math.sqrt(sum(x * x for x in frame) / FRAME))
                self.recent.append(self.energy[-1])
            self.dirty = True

    def emit(self, event):
        with self.emit_lock:
            if self.closed or not self.listener:
                return False
            try:
                self.listener(event)
            except Exception:
                pass  # A broken sink must not kill the worker; the bridge owns its failure.
            return True

    def transcribe(self, samples, beam):
        kept = []
        for segment in self.engine.transcribe(samples, beam):
            if getattr(segment, 'no_speech_prob', 0.0) > 0.6 and getattr(segment, 'avg_logprob', 0.0) < -1.0:
                continue  # Whisper's own silence-hallucination test.
            if not HALLUCINATION.search(segment.text):
                kept.append(segment.text.strip())
        text = collapse_repetition(' '.join(part for part in kept if part))
        if len(text) > MAX_CHARS_PER_SECOND * len(samples) / RATE + 10:
            return ''
        text = trim_overlap(self.boundary, text) if self.boundary and text else text
        return polish(text, self.engine.replacements)

    def adapt(self):
        """Under ``lock``: follow the noise floor so quiet voices and steady noise are told apart."""
        if len(self.recent) >= NOISE_MIN_FRAMES:
            floor = sorted(self.recent)[len(self.recent) // 20]
            self.threshold = min(MAX_SPEECH_RMS, max(MIN_SPEECH_RMS, floor * NOISE_RATIO))

    def voiced(self):
        return sum(e >= self.threshold for e in self.energy) >= MIN_VOICED_FRAMES

    def plan(self):
        """Under ``lock``: pick what this pass does. Returns (samples, beam, cut, forced) or None."""
        if not self.dirty:
            return None
        self.dirty = False
        self.adapt()
        if not self.voiced():
            if len(self.audio) > RATE:  # Idle silence must not accumulate.
                keep = RATE // 2 // FRAME
                del self.audio[:len(self.audio) - keep * FRAME - len(self.audio) % FRAME]
                del self.energy[:-keep]
            return None
        frames = len(self.energy)
        tail = 0
        while tail < frames and self.energy[frames - 1 - tail] < self.threshold:
            tail += 1
        if tail * FRAME >= self.engine.pause * RATE:
            return array('f', self.audio[:frames * FRAME]), FINAL_BEAM, frames * FRAME, False
        if len(self.audio) >= self.engine.max_utterance * RATE:
            window = range(max(0, frames - CUT_WINDOW_FRAMES), frames - CUT_MARGIN_FRAMES)
            cut = min(window, key=lambda i: self.energy[i]) * FRAME
            return array('f', self.audio[:cut]), FINAL_BEAM, cut, True
        return array('f', self.audio), PARTIAL_BEAM, 0, False

    def tick(self):
        with self.work:
            if self.closed or self.failed:
                return
            with self.lock:
                plan = self.plan()
            if plan is None:
                return
            samples, beam, cut, forced = plan
            try:
                text = self.transcribe(samples, beam)
            except Exception:
                self.failed = True
                self.emit(Error())  # Never carries the cause: it could contain private data.
                return
            if cut:
                self.commit(text, cut, forced)
            elif text and text != self.shown:
                if self.emit(LineTextChanged(Line(self.next_id, text))):
                    self.shown = text

    def commit(self, text, cut, forced):
        line = Line(self.next_id, text)
        with self.lock:
            del self.audio[:cut]
            del self.energy[:cut // FRAME]
            self.dirty = len(self.audio) > 0
        self.next_id += 1
        self.shown, self.boundary = '', (text if forced else None)
        if text:
            self.lines.append(line)
            self.emit(LineCompleted(line))

    def halt(self):
        self.wake.set()
        if self.thread and self.thread is not threading.current_thread():
            self.thread.join(10)

    def stop(self):
        self.halt()
        with self.work:
            if self.closed or self.failed:
                return None
            with self.lock:
                samples = array('f', self.audio)
                self.adapt()
                speaking = self.voiced()
            try:
                text = self.transcribe(samples, FINAL_BEAM) if speaking else ''
            except Exception:
                self.failed = True
                return None
            if text:
                self.lines.append(Line(self.next_id, text))
            return Result(list(self.lines))

    def close(self):
        with self.emit_lock:
            self.closed = True
        self.halt()
        with self.lock:
            self.audio, self.energy = array('f'), []


class WhisperEngine:
    max_utterance = MAX_UTTERANCE_SECONDS  # seconds of audio before a forced cut; engines may override
    pause = PAUSE_SECONDS  # silence that closes a line; engines may override
    replacements = ()  # user text rules (postprocess.load_rules), set by the bridge

    def __init__(self, model):
        self.model = model

    def transcribe(self, samples, beam):
        """Engine hook of the stream: PARTIAL_BEAM or FINAL_BEAM pass -> iterable of Segment-like objects."""
        segments, _ = self.model.transcribe(
            self.to_audio(samples), language='es', beam_size=beam,
            condition_on_previous_text=False, vad_filter=True,
            vad_parameters={'min_silence_duration_ms': 500},
            temperature=0.0 if beam == PARTIAL_BEAM else [0.0, 0.2, 0.4])
        return segments

    def to_audio(self, samples):
        try:
            import numpy
        except ImportError:  # Unit tests with a fake model need no numpy.
            return samples
        return numpy.asarray(samples, dtype=numpy.float32)

    def create_stream(self, update_interval=0.5):
        return WhisperStream(self, update_interval)

    def warmup(self):
        noise = random.Random(0)
        audio = [noise.uniform(-0.05, 0.05) for _ in range(RATE)]
        segments, _ = self.model.transcribe(self.to_audio(array('f', audio)), language='es',
                                            beam_size=PARTIAL_BEAM, vad_filter=False)
        list(segments)  # transcribe() is lazy: consume it to compile kernels.

    def close(self):
        self.model = None


def load_whisper(path):
    from faster_whisper import WhisperModel
    engine = WhisperEngine(WhisperModel(str(path), device='cuda', compute_type='float16'))
    engine.warmup()
    return engine
