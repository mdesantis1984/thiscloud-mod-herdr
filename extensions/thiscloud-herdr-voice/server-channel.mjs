import { spawn as nodeSpawn } from 'node:child_process';
import { connect as nodeConnect } from 'node:net';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';

const SPAWN_EVERY_MS = 2000; // A crashing server must not be respawned on every retry.
const RETRY_MS = 100;
const NO_SERVER = new Set(['ENOENT', 'ECONNREFUSED']);

// A child-like channel to the shared voice server (voice_server.py), usable as Transport's `spawnChild`:
// stdin.write/end/writableLength/on, stdout 'data', 'exit', 'error' and kill(). The channel connects to the Unix
// socket in `dir`; when nobody listens it spawns the server (detached, so it outlives this session) and retries
// until Transport's ready timer gives up. kill() only drops this connection: the server belongs to every session.
export function createServerChannel({ dir, spawn = nodeSpawn, connect = nodeConnect, now = Date.now,
  retryMs = RETRY_MS, spawnEveryMs = SPAWN_EVERY_MS }) {
  const path = join(dir, 'server.sock');
  let lastSpawn; // shared by every channel of this factory

  return (file, args, options) => {
    const channel = new EventEmitter();
    let socket, live, timer, done = false, exited = false, heard = false;

    const exit = () => {
      if (exited) return;
      exited = true;
      channel.emit('exit', 0);
    };
    const fail = error => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      channel.emit('error', error);
    };
    const retry = () => { if (!done) timer = setTimeout(attempt, retryMs); };

    const launch = () => {
      const t = now();
      if (lastSpawn !== undefined && t - lastSpawn < spawnEveryMs) return;
      lastSpawn = t;
      try {
        const server = spawn(file, [...args, dir], { shell: false, detached: true, stdio: 'ignore', env: options?.env });
        server.once('error', fail);
        // Exit 0 means another server won the lock: keep connecting. Any other exit before this channel heard
        // anything is a broken runtime, reported now so the fallback engine does not wait for the ready timeout.
        server.once('exit', code => {
          if (code !== 0 && !heard) fail(new Error(`Voice server exited with code ${code}`));
        });
        server.unref();
      } catch (error) { fail(error); }
    };

    function attempt() {
      if (done) return;
      const current = socket = connect(path);
      let opened = false, bytes = false;
      current.once('connect', () => { opened = true; live = current; });
      current.on('data', chunk => { bytes = heard = true; channel.stdout.emit('data', chunk); });
      current.on('error', error => {
        if (opened) return; // 'close' follows and reports the end of the connection
        if (!NO_SERVER.has(error.code)) return fail(error);
        launch();
        retry();
      });
      current.once('close', () => {
        if (live === current) live = undefined;
        if (!opened) return;
        // Closed before saying anything: the server was exiting from idle as we connected.
        if (done || bytes) exit(); else retry();
      });
    }

    channel.stdout = new EventEmitter();
    channel.stdin = new EventEmitter();
    channel.stdin.write = (data, done) => {
      if (live && !live.destroyed) return live.write(data, done);
      queueMicrotask(() => done?.(new Error('Voice server channel closed')));
      return false;
    };
    channel.stdin.end = data => {
      if (!live || live.destroyed) return channel.kill();
      done = true;
      clearTimeout(timer);
      live.end(data);
    };
    Object.defineProperty(channel.stdin, 'writableLength', { get: () => live?.writableLength ?? 0 });
    channel.kill = () => {
      done = true;
      clearTimeout(timer);
      socket?.destroy();
      if (live) live.destroy(); else queueMicrotask(exit);
      return true;
    };

    attempt();
    return channel;
  };
}
