"""Local timing telemetry: one JSON object per line under the user's state directory.

Entries hold timings and fixed labels only, never dictated text or error text. Failures are swallowed:
telemetry must never break dictation.
"""
import json
import os
from pathlib import Path

MAX_BYTES = 262144
KEEP = 200


def state_dir(environ):
    for name, tail in (('XDG_STATE_HOME', 'pi-voice'), ('HOME', '.local/state/pi-voice')):
        base = environ.get(name, '')
        if os.path.isabs(base):
            return Path(base) / tail
    return None


def append(path, entry, max_bytes=MAX_BYTES, keep=KEEP):
    try:
        path = Path(path)
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        fd = os.open(path, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600)
        try:
            os.write(fd, (json.dumps(entry, separators=(',', ':')) + '\n').encode())
        finally:
            os.close(fd)
        if path.stat().st_size > max_bytes:
            lines = path.read_bytes().splitlines(keepends=True)[-keep:]
            temp = path.with_name(path.name + '.tmp')
            tfd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            try:
                os.write(tfd, b''.join(lines))
            finally:
                os.close(tfd)
            os.replace(temp, path)
    except Exception:
        pass
