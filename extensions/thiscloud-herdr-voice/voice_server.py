"""One voice engine per user, shared by every Pi session over a Unix socket.

The first session that needs dictation spawns this process. An exclusive flock(2) on server.lock makes it the
only server: a second one exits before loading anything, and the kernel drops the lock when the holder dies.
The socket speaks the bridge.py NDJSON protocol. Only one session owns a take at a time; a START from another
session gets {"kind":"busy"}. After `idle` seconds without a take the process exits, which is the only reliable
way to give the NPU memory back. The next take spawns a fresh server.
"""
import time

PROCESS_START = time.monotonic()  # before the heavy imports below, so startup_s covers them

import fcntl
import json
import math
import os
import socket
import struct
import sys
import threading
from pathlib import Path

from bridge import ENGINES, MAX_LINE, Bridge, GpuUnavailable, configure, out_of_memory
from telemetry import append, state_dir

DEFAULT_IDLE_MINUTES = 15
COMFORTABLE_IDLE_MINUTES = 15
PRESSURE_IDLE_MINUTES = 5
COMFORTABLE_MEM_GIB = 16.0
LOW_MEM_GIB = 8.0
MEM_CHECK_INTERVAL = 5.0
BUSY = 'busy'
LOCK_NAME, SOCKET_NAME, PID_NAME = 'server.lock', 'server.sock', 'server.pid'
LOAD_FAILURE_GRACE = 3.0  # keep answering the load error so the session that spawned us hears it
POLL = 0.1
# A malformed message ends only its session; any other failure is the engine's and stops the server.
PROTOCOL_ERRORS = (ValueError, KeyError, TypeError, struct.error)


def mem_available_gib(path='/proc/meminfo'):
    """Returns MemAvailable in GiB from /proc/meminfo, or None if unavailable."""
    try:
        with open(path, encoding='utf-8') as handle:
            for line in handle:
                if line.startswith('MemAvailable:'):
                    parts = line.split()
                    if len(parts) >= 2:
                        return int(parts[1]) / (1024 * 1024)
    except (OSError, ValueError):
        return None
    return None


def idle_seconds(environ, mem_gib=None):
    try:
        minutes = float(environ.get('PI_VOICE_IDLE_MINUTES', ''))
    except ValueError:
        minutes = 0
    if math.isfinite(minutes) and minutes > 0:
        return minutes * 60
    if mem_gib is None:
        return DEFAULT_IDLE_MINUTES * 60
    if mem_gib >= COMFORTABLE_MEM_GIB:
        return COMFORTABLE_IDLE_MINUTES * 60
    if mem_gib < LOW_MEM_GIB:
        return PRESSURE_IDLE_MINUTES * 60
    return DEFAULT_IDLE_MINUTES * 60


def idle_policy(environ, mem_reader=mem_available_gib, interval=MEM_CHECK_INTERVAL):
    """Returns a callable yielding the current idle timeout in seconds, caching /proc/meminfo reads."""
    cached = [None, 0.0]

    def current():
        now = time.monotonic()
        if cached[0] is None or now - cached[1] >= interval:
            cached[0] = idle_seconds(environ, mem_gib=mem_reader())
            cached[1] = now
        return cached[0]

    return current


def acquire(path):
    """Exclusive non-blocking lock on a non-inheritable descriptor; None when another server holds it."""
    fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_CLOEXEC, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        os.close(fd)
        return None
    return fd


class Session:
    def __init__(self, conn):
        self.conn = conn
        self.lock = threading.Lock()
        self.alive = True

    def send(self, message):
        line = json.dumps(message, ensure_ascii=True, separators=(',', ':'))
        if len(line) > MAX_LINE:
            raise ValueError('Output line limit')
        with self.lock:
            if not self.alive:
                return
            try:
                self.conn.sendall((line + '\n').encode('ascii'))
            except OSError:
                self.close()

    def close(self):
        self.alive = False
        try:
            self.conn.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass


class Server:
    def __init__(self, listener, load, idle, record=None):
        self.listener, self.load, self.idle, self.record = listener, load, idle, record
        self.lock = threading.Lock()  # sessions, owner and every Bridge call
        self.sessions = set()
        self.owner = None
        self.bridge = None
        self.failure = None  # error message sent to sessions when the engine never loaded
        self.stopping = threading.Event()
        self.last = time.monotonic()
        self.code = 0

    def emit(self, message):
        owner = self.owner  # engine worker threads emit partials; never take self.lock here
        if owner is not None:
            owner.send(message)

    def note(self, began, ok, detail):
        """Hands the load timings to `record`; a failing recorder never affects the load."""
        if self.record is None:
            return
        entry = {'ts': time.strftime('%Y-%m-%dT%H:%M:%S%z'), 'ok': ok,
                 'total_s': round(time.monotonic() - began, 2), 'startup_s': round(max(began - PROCESS_START, 0), 2)}
        try:
            self.record({**entry, **detail})
        except Exception:
            pass

    def load_engine(self):
        began = time.monotonic()
        try:
            engine = self.load()
        except GpuUnavailable:
            self.note(began, False, {'reason': 'gpu-unavailable'})
            return self.fail_load({'kind': 'error', 'reason': 'gpu-unavailable'})
        except Exception as error:
            # Only the reason is reported, never the text of the error.
            memory = out_of_memory(error)
            self.note(began, False, {'reason': 'out-of-memory' if memory else 'error'})
            return self.fail_load({'kind': 'error', 'reason': 'out-of-memory'} if memory else {'kind': 'error'})
        ready_s = round(time.monotonic() - began, 2)
        wait_bg = getattr(engine, 'wait_background', None)
        if wait_bg is None:
            self.note(began, True, dict(getattr(engine, 'load_stats', {})))
        with self.lock:
            self.bridge = Bridge(engine, self.emit)
            self.last = time.monotonic()
            for session in list(self.sessions):
                session.send({'kind': 'ready'})
        if wait_bg is not None:
            def finish_note():
                try:
                    wait_bg()
                finally:
                    self.note(began, True, {**dict(getattr(engine, 'load_stats', {})), 'ready_s': ready_s})
            threading.Thread(target=finish_note, daemon=True).start()

    def fail_load(self, message):
        with self.lock:
            self.failure, self.code = message, 1
            self.failed_at = time.monotonic()
            for session in list(self.sessions):
                session.send(message)
                session.close()

    def accept(self, conn):
        session = Session(conn)
        with self.lock:
            if self.failure is not None:
                session.send(self.failure)
                session.close()
                conn.close()
                return
            self.sessions.add(session)
            if self.bridge is not None:
                session.send({'kind': 'ready'})
        threading.Thread(target=self.read, args=(session,), daemon=True).start()

    def read(self, session):
        reader = session.conn.makefile('rb')
        try:
            while session.alive and not self.stopping.is_set():
                line = reader.readline(MAX_LINE + 2)
                if not line or not self.handle(session, line):
                    break
        except OSError:
            pass
        finally:
            self.drop(session)
            reader.close()
            session.conn.close()

    def handle(self, session, line):
        """False ends this session."""
        try:
            if len(line) > MAX_LINE or not line.endswith(b'\n'):
                raise ValueError('Input line limit')
            message = json.loads(line)
            if not isinstance(message, dict):
                raise ValueError('Expected object')
        except ValueError:
            session.send({'id': None, 'kind': 'error'})
            return False
        op, take = message.get('op'), message.get('id')
        with self.lock:
            if self.stopping.is_set():
                return False  # exiting: a new take must not be acknowledged and then lose its engine
            if op == 'SHUTDOWN':
                return False  # this session leaves; the server keeps serving the others
            if op == 'SERVER_SHUTDOWN':
                if self.owner is not None:
                    session.send({'kind': BUSY})
                    return False
                self.stopping.set()
                session.send({'kind': 'shutdown'})
                return False
            if self.bridge is None:
                session.send({'id': take if isinstance(take, str) else None, 'kind': 'error'})
                return False
            if self.owner is not None and self.owner is not session:
                if op == 'START':
                    session.send({'id': take if isinstance(take, str) else None, 'kind': BUSY})
                return True  # other ops of a rejected session never touch the running take
            if op != 'START' and self.owner is None:
                return True  # late frames of an ended take
            self.owner = session
            try:
                self.bridge.handle(message)
            except Exception as error:
                # Never echo private audio, transcripts or traces; the session is desynchronized now.
                session.send({'id': self.bridge.id, 'kind': 'error'})
                self.release()
                if not isinstance(error, PROTOCOL_ERRORS):
                    self.stopping.set()  # an engine failure: the next take gets a fresh process
                return False
            if self.bridge.stream is None:
                self.release()
            return True

    def release(self):
        self.bridge.discard()
        self.owner = None
        self.last = time.monotonic()

    def drop(self, session):
        session.close()
        with self.lock:
            self.sessions.discard(session)
            if self.owner is session:
                self.release()

    def idle_expired(self):
        """Decides the exit under the lock, so no START can slip in between the decision and the shutdown."""
        with self.lock:
            if self.failure is not None:
                expired = time.monotonic() - self.failed_at >= LOAD_FAILURE_GRACE
            else:
                limit = self.idle() if callable(self.idle) else self.idle
                expired = self.bridge is not None and self.owner is None and time.monotonic() - self.last >= limit
            if expired:
                self.stopping.set()
            return expired

    def serve(self):
        threading.Thread(target=self.load_engine, daemon=True).start()
        self.listener.settimeout(POLL)
        while not self.stopping.is_set() and not self.idle_expired():
            try:
                conn, _ = self.listener.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            conn.settimeout(None)
            self.accept(conn)
        self.stopping.set()


def run(directory, load, idle, record=None):
    """Serve until idle; 0 when another server already runs or after a clean idle exit, 1 on load failure."""
    code, lock = serve_locked(directory, load, idle, record)
    if lock is not None:
        os.close(lock)
    return code


def serve_locked(directory, load, idle, record=None):
    """Serve until idle and return (exit code, lock descriptor or None). The lock is left open on purpose: main()
    ends the process with it held, so the kernel releases it together with the NPU memory and a successor can never
    load while this process still holds the model."""
    directory = Path(directory)
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(directory, 0o700)
    lock = acquire(directory / LOCK_NAME)
    if lock is None:
        return 0, None
    path = directory / SOCKET_NAME
    pid_path = directory / PID_NAME
    listener = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    server = None
    try:
        # Only the lock holder may remove a socket left behind by a crashed server.
        try:
            path.unlink()
        except FileNotFoundError:
            pass
        old = os.umask(0o177)
        try:
            listener.bind(str(path))
            fd = os.open(pid_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            try:
                os.write(fd, f"{os.getpid()}\n".encode('ascii'))
            finally:
                os.close(fd)
        finally:
            os.umask(old)
        listener.listen(16)
        server = Server(listener, load, idle, record)
        server.serve()
        return server.code, lock
    finally:
        # Unlink before the lock is released, so a successor never loses its own socket.
        try:
            path.unlink()
        except FileNotFoundError:
            pass
        try:
            pid_path.unlink()
        except FileNotFoundError:
            pass
        listener.close()
        if server is not None:
            with server.lock:
                for session in list(server.sessions):
                    session.close()
                if server.bridge is not None:
                    server.bridge.discard()
                    server.bridge.engine.close()


def main(argv=None, environ=None):
    argv, environ = sys.argv if argv is None else argv, os.environ if environ is None else environ
    if len(argv) != 4 or argv[2] not in ENGINES:
        return 2
    model, name, directory = Path(argv[1]), argv[2], argv[3]

    def load():
        engine = ENGINES[name](model)
        configure(engine, environ)
        return engine

    logs = state_dir(environ)
    record = None if logs is None else lambda entry: append(logs / 'loads.jsonl', {**entry, 'engine': name})
    code, _lock = serve_locked(directory, load, idle_policy(environ), record)
    return code  # _lock stays open until os._exit


if __name__ == '__main__':
    code = main()
    sys.stdout.flush()
    os._exit(code)  # engine worker threads must not keep the NPU memory alive
