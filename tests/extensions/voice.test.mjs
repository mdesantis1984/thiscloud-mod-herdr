import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  enginePolicy,
  engineRuntime,
  transportOptions,
  sharedServerDir,
  guardEvent,
  FallbackTransport,
} from "../../extensions/thiscloud-herdr-voice/engines.mjs";
import {
  Controller,
  LineDecoder,
  MAX_PCM_BUFFER_BYTES,
} from "../../extensions/thiscloud-herdr-voice/controller.mjs";
import {
  BAND_EDGES,
  pcmBands,
  LevelMeter,
} from "../../extensions/thiscloud-herdr-voice/level-meter.mjs";
import {
  gpuUnavailableMessage,
  gpuStatus,
  nvidiaLibraryPath,
  Transport,
  OUT_OF_MEMORY_MESSAGE,
  BUSY_MESSAGE,
} from "../../extensions/thiscloud-herdr-voice/transport.mjs";
import {
  PVRECORDER_VERSION,
  INSTALL_COMMAND,
  resolvePvRecorder,
} from "../../extensions/thiscloud-herdr-voice/pvrecorder-resolve.mjs";
import { capture } from "../../extensions/thiscloud-herdr-voice/capture.mjs";
import {
  stateDir,
  appendRecord,
  readRecords,
  summarize,
} from "../../extensions/thiscloud-herdr-voice/telemetry.mjs";

const VOICE_DIR = fileURLToPath(new URL("../../extensions/thiscloud-herdr-voice", import.meta.url));

function makeMockChild() {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.killed = false;
  child.sent = [];
  let pendingBuf = "";
  child.stdin.on("data", (chunk) => {
    pendingBuf += chunk.toString("utf8");
    const lines = pendingBuf.split("\n");
    pendingBuf = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim()) child.sent.push(JSON.parse(line));
    }
  });
  child.kill = () => {
    child.killed = true;
    queueMicrotask(() => child.emit("exit", 0, null));
    return true;
  };
  return child;
}

test("voice engines: enginePolicy, engineRuntime, transportOptions, sharedServerDir, and guardEvent", () => {
  assert.deepEqual(enginePolicy({}), { policy: "auto", candidates: ["tinyasr", "parakeet", "whisper-npu", "moonshine"] });
  assert.deepEqual(enginePolicy({ PI_VOICE_ENGINE: "tinyasr" }), {
    policy: "tinyasr",
    candidates: ["tinyasr", "parakeet", "whisper-npu", "moonshine"],
  });
  assert.deepEqual(enginePolicy({ PI_VOICE_ENGINE: "whisper" }), {
    policy: "whisper",
    candidates: ["whisper", "tinyasr", "parakeet", "whisper-npu", "moonshine"],
  });
  assert.deepEqual(enginePolicy({ PI_VOICE_ENGINE: "parakeet" }), {
    policy: "parakeet",
    candidates: ["parakeet", "whisper-npu", "moonshine"],
  });
  assert.deepEqual(enginePolicy({ PI_VOICE_ENGINE: "whisper-npu" }), {
    policy: "whisper-npu",
    candidates: ["whisper-npu", "moonshine"],
  });
  assert.deepEqual(enginePolicy({ PI_VOICE_ENGINE: "moonshine" }), { policy: "moonshine", candidates: ["moonshine"] });
  assert.deepEqual(enginePolicy({ PI_MOONSHINE_HOME: "/custom/moon" }), { policy: "moonshine", candidates: ["moonshine"] });

  const parakeet = engineRuntime("parakeet", {}, "/home/tester");
  assert.equal(parakeet.gpu, false);
  assert.equal(parakeet.python, "/home/tester/.gentle-shell/voice-parakeet/.venv/bin/python");
  assert.equal(parakeet.model, "/home/tester/.gentle-shell/voice-parakeet/models/parakeet-tdt-0.6b-v3-int8");
  assert.equal(transportOptions(parakeet).readyTimeout, 30000);

  const npu = engineRuntime("whisper-npu", { PI_VOICE_NPU_HOME: "/opt/npu" }, "/home/tester");
  const npuOpts = transportOptions(npu);
  assert.equal(npuOpts.readyTimeout, 180000);
  assert.equal(npuOpts.env.OCL_ICD_VENDORS, "/opt/npu/icd");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-voice-eng-"));
  try {
    assert.equal(sharedServerDir({ XDG_RUNTIME_DIR: tmp }, "parakeet"), path.join(tmp, "pi-voice-parakeet"));
    assert.equal(sharedServerDir({ XDG_RUNTIME_DIR: tmp }, "whisper-npu"), path.join(tmp, "pi-voice"));
    assert.equal(sharedServerDir({ XDG_RUNTIME_DIR: "relative/dir" }, "parakeet"), undefined);
    assert.equal(sharedServerDir({}, "parakeet"), undefined);

    const guardFile = path.join(tmp, "last-event");
    fs.writeFileSync(guardFile, "\x1b[31mNVIDIA\x1b[0m recovered\x07\nsecond line\n", "utf8");
    assert.equal(guardEvent(guardFile), "NVIDIA recovered");
    assert.equal(guardEvent(path.join(tmp, "missing")), "");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("voice engines: FallbackTransport skips unavailable GPU and falls back when a candidate fails before ready", async () => {
  const notices = [];
  const created = [];
  let nowMs = 1000;

  const ft = new FallbackTransport({
    candidates: ["whisper", "parakeet", "moonshine"],
    bridge: path.join(VOICE_DIR, "bridge.py"),
    kernel: "6.14.0-test",
    gpuReady: () => false,
    now: () => nowMs,
    env: {},
    notify: (text, meta) => notices.push({ text, meta }),
    event: () => {},
    failure: () => {
      throw new Error("should not reach terminal failure while fallback remains");
    },
    create: (opts) => {
      created.push(opts.engine);
      if (opts.engine === "parakeet") {
        return {
          booted: false,
          closed: false,
          async send() {
            opts.failure("OOM", "out-of-memory");
            throw new Error("OOM");
          },
          async close() {
            this.closed = true;
          },
        };
      }
      return {
        booted: true,
        closed: false,
        async send(msg) {
          return { ok: true, op: msg.op, engine: opts.engine };
        },
        async close() {
          this.closed = true;
        },
      };
    },
  });

  const res = await ft.send({ op: "START", id: "take-1" });
  assert.deepEqual(created, ["parakeet", "moonshine"]);
  assert.equal(res.engine, "moonshine");
  assert.equal(notices.length, 2);
  assert.match(notices[0].text, /GPU no disponible/);
  assert.match(notices[1].text, /sin memoria/);
  await ft.close();
  assert.equal(ft.closed, true);
});

test("voice controller: full take lifecycle, pre-ready PCM buffering, line sanitization, cancel, and LineDecoder limits", async () => {
  const states = [];
  const previews = [];
  const pasted = [];
  const errors = [];
  const sent = [];
  let releaseStart;
  let pushFrame;
  let micClosed = 0;

  const ctrl = new Controller({
    label: "Parakeet CPU",
    state: (s) => states.push(s),
    preview: (p) => previews.push(p),
    paste: (t) => pasted.push(t),
    error: (e) => errors.push(e),
    send: async (msg) => {
      sent.push(msg);
      if (msg.op === "START") {
        await new Promise((resolve) => {
          releaseStart = resolve;
        });
      }
    },
    capture: (onFrame) => {
      pushFrame = onFrame;
      return {
        close() {
          micClosed += 1;
        },
      };
    },
  });

  const startPromise = ctrl.toggle();
  assert.equal(ctrl.state, "starting");
  await pushFrame("AAAA");
  await pushFrame("BBBB");
  assert.equal(sent.filter((m) => m.op === "AUDIO").length, 0, "frames stay buffered until START settles");

  releaseStart();
  await startPromise;
  assert.equal(ctrl.state, "recording");
  assert.deepEqual(
    sent.filter((m) => m.op === "AUDIO").map((m) => m.pcm),
    ["AAAA", "BBBB"],
  );

  const takeId = sent[0].id;
  ctrl.receive({ id: takeId, kind: "partial", line: 0, text: "hola\x00mundo" });
  assert.equal(previews.at(-1), "hola mundo");
  ctrl.receive({ id: takeId, kind: "final", line: 0, text: "Hola mundo" });
  ctrl.receive({ id: takeId, kind: "final", line: "1", text: "desde Herdr" });

  await ctrl.toggle();
  assert.equal(ctrl.state, "stopping");
  assert.equal(micClosed, 1);
  assert.equal(sent.at(-1).op, "STOP");

  ctrl.receive({ id: takeId, kind: "stopped" });
  // Duplicate STOP after clear must be ignored cleanly
  ctrl.receive({ id: takeId, kind: "stopped" });
  assert.equal(ctrl.state, "idle");
  assert.deepEqual(pasted, ["Hola mundo desde Herdr"]);
  assert.deepEqual(errors, []);
  assert.equal(MAX_PCM_BUFFER_BYTES, 16000 * 2 * 60);

  // LineDecoder handles split chunks and rejects oversized/non-object payloads
  const decoded = [];
  const dec = new LineDecoder((m) => decoded.push(m));
  dec.push(Buffer.from('{"kind":"par'));
  dec.push(Buffer.from('tial","text":"ok"}\n{"kind":"stopped"}\n'));
  assert.deepEqual(decoded, [{ kind: "partial", text: "ok" }, { kind: "stopped" }]);
  assert.throws(() => new LineDecoder(() => {}).push(Buffer.from("[1,2]\n")), /Invalid NDJSON/);
  assert.throws(() => new LineDecoder(() => {}).push(Buffer.alloc(65537, 65)), /NDJSON line limit/);
});

test("voice level-meter & capture: 8-band FFT accuracy, LevelMeter fading, and PvRecorder lifecycle", async () => {
  assert.equal(BAND_EDGES.length, 9);
  assert.deepEqual(pcmBands(new Int16Array(512)), [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.throws(() => pcmBands(new Int16Array(513)), /PCM frame limit/);

  // Pure 1500 Hz tone at 16 kHz must concentrate energy in band 4 ([1000, 2000) Hz)
  const tone = new Int16Array(512);
  for (let i = 0; i < tone.length; i += 1) {
    tone[i] = Math.round(Math.sin((2 * Math.PI * 1500 * i) / 16000) * 20000);
  }
  const bands = pcmBands(tone);
  assert.equal(bands.length, 8);
  const peakIdx = bands.indexOf(Math.max(...bands));
  assert.equal(peakIdx, 4, `expected 1500 Hz peak in band 4, got ${peakIdx} (${bands.join(",")})`);
  for (const b of bands) assert.ok(b >= 0 && b <= 1);

  // LevelMeter freezes into fading on recording -> stopping and clears cleanly
  const shown = [];
  let tick = 100;
  const meter = new LevelMeter({
    show: (v) => shown.push(v),
    now: () => tick,
    schedule: () => 42,
    unschedule: () => {},
  });
  meter.state("recording");
  assert.equal(meter.mode, "recording");
  tick += 100;
  meter.state("stopping");
  assert.equal(meter.mode, "fading");
  meter.clear();
  assert.equal(meter.mode, "idle");
  assert.equal(shown.at(-1), undefined);

  // capture() rejects bad sample rate and releases handle, or streams frames and cleans up
  let releasedBad = 0;
  class BadRateRecorder {
    sampleRate = 48000;
    release() {
      releasedBad += 1;
    }
  }
  assert.throws(() => capture(BadRateRecorder, () => {}, () => {}), /16000 Hz/);
  assert.equal(releasedBad, 1);

  const frames = [];
  const levels = [];
  let stopped = 0;
  let released = 0;
  let doneFrame;
  const firstFrame = new Promise((r) => {
    doneFrame = r;
  });
  class MockRecorder {
    sampleRate = 16000;
    start() {}
    readSync() {
      return Int16Array.from([0, 1000, -1000, 500]);
    }
    stop() {
      stopped += 1;
    }
    release() {
      released += 1;
    }
  }
  const mic = capture(
    MockRecorder,
    async (b64) => {
      frames.push(b64);
      doneFrame();
    },
    () => {
      throw new Error("unexpected capture error");
    },
    (lvl) => levels.push(lvl),
  );
  await firstFrame;
  mic.close();
  assert.equal(frames.length >= 1, true);
  assert.equal(Buffer.from(frames[0], "base64").readInt16LE(2), 1000);
  assert.equal(levels[0].length, 8);
  assert.equal(stopped, 1);
  assert.equal(released, 1);
});

test("voice transport, pvrecorder-resolve, and telemetry contracts", async () => {
  assert.match(gpuUnavailableMessage("6.14.0"), /6\.14\.0/);
  assert.match(gpuStatus("moonshine", () => false), /Moonshine CPU/);
  assert.match(gpuStatus("whisper-npu", () => false), /NPU/);
  assert.match(gpuStatus("whisper", () => true), /driver NVIDIA cargado/);
  assert.match(gpuStatus("whisper", () => false, "6.14.0"), /sin driver NVIDIA/);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-voice-misc-"));
  try {
    // nvidiaLibraryPath collects sorted nvidia/*/lib directories
    const libA = path.join(tmp, ".venv", "lib", "python3.12", "site-packages", "nvidia", "cublas", "lib");
    const libB = path.join(tmp, ".venv", "lib", "python3.12", "site-packages", "nvidia", "cudnn", "lib");
    fs.mkdirSync(libA, { recursive: true });
    fs.mkdirSync(libB, { recursive: true });
    assert.equal(nvidiaLibraryPath(tmp), `${libA}:${libB}`);

    // Transport protocol round-trip with mock child + busy/OOM mapping
    const child = makeMockChild();
    const events = [];
    const failures = [];
    const tr = new Transport({
      python: "python3",
      bridge: path.join(VOICE_DIR, "bridge.py"),
      model: path.join(tmp, "model"),
      engine: "parakeet",
      spawnChild: () => child,
      event: (m) => events.push(m),
      failure: (msg, reason) => failures.push({ msg, reason }),
    });
    const startP = tr.send({ op: "START", id: "t1" });
    child.stdout.write('{"kind":"ready"}\n');
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(child.sent[0].op, "START");
    child.stdout.write('{"kind":"started","id":"t1"}\n');
    await startP;
    child.stdout.write('{"kind":"final","id":"t1","line":0,"text":"hola"}\n');
    const stopP = tr.send({ op: "STOP", id: "t1" });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(child.sent.at(-1).op, "STOP");
    child.stdout.write('{"kind":"stopped","id":"t1"}\n');
    await stopP;
    assert.equal(events.some((e) => e.kind === "final" && e.text === "hola"), true);

    child.stdout.write('{"kind":"busy"}\n');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(failures.at(-1).msg, BUSY_MESSAGE);
    assert.equal(OUT_OF_MEMORY_MESSAGE.includes("Sin memoria"), true);
    await tr.close();

    // pvrecorder-resolve finds exact version in pluginDir and falls back to agentDir/npm
    const pluginDir = path.join(tmp, "plugin");
    const agentDir = path.join(tmp, "agent");
    const fakePkg = path.join(agentDir, "npm", "node_modules", "@picovoice", "pvrecorder-node");
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.mkdirSync(fakePkg, { recursive: true });
    fs.writeFileSync(path.join(pluginDir, "package.json"), "{}");
    fs.writeFileSync(path.join(agentDir, "npm", "package.json"), "{}");
    fs.writeFileSync(path.join(fakePkg, "package.json"), JSON.stringify({ name: "@picovoice/pvrecorder-node", version: PVRECORDER_VERSION, main: "index.cjs" }));
    fs.writeFileSync(path.join(fakePkg, "index.cjs"), "module.exports = { PvRecorder: function MockPv() {} };\n");
    const resolved = resolvePvRecorder({ pluginDir, agentDir });
    assert.equal(typeof resolved.PvRecorder, "function");
    assert.equal(resolved.root, path.join(agentDir, "npm"));

    // Mismatched version in a separate root (avoids Node require.cache) reports actionable error
    const badAgentDir = path.join(tmp, "agent-bad");
    const badPkg = path.join(badAgentDir, "npm", "node_modules", "@picovoice", "pvrecorder-node");
    fs.mkdirSync(badPkg, { recursive: true });
    fs.writeFileSync(path.join(badAgentDir, "npm", "package.json"), "{}");
    fs.writeFileSync(path.join(badPkg, "package.json"), JSON.stringify({ name: "@picovoice/pvrecorder-node", version: "9.9.9", main: "index.cjs" }));
    fs.writeFileSync(path.join(badPkg, "index.cjs"), "module.exports = { PvRecorder: function BadPv() {} };\n");
    assert.throws(() => resolvePvRecorder({ pluginDir, agentDir: badAgentDir }), (err) => {
      assert.match(err.message, /found 9\.9\.9/);
      assert.equal(err.message.includes(INSTALL_COMMAND), true);
      return true;
    });

    // telemetry stateDir, appendRecord rotation, readRecords torn-line tolerance, summarize
    assert.equal(stateDir({ XDG_STATE_HOME: tmp }, "/home/x"), path.join(tmp, "pi-voice"));
    assert.equal(stateDir({}, "/home/x"), "/home/x/.local/state/pi-voice");
    const logPath = path.join(tmp, "state", "starts.jsonl");
    for (let i = 0; i < 20; i += 1) {
      appendRecord(logPath, { ok: true, wait_s: 0.2 + i * 0.1 }, { maxBytes: 120, keep: 5 });
    }
    fs.appendFileSync(logPath, "{torn json\n");
    const recs = readRecords(logPath, 10);
    assert.equal(recs.length <= 6, true);
    const summary = summarize(
      [{ ok: true, wait_s: 0.4 }, { ok: true, wait_s: 0.8 }, { ok: true, wait_s: 1.2 }],
      [{ ok: true, total_s: 2.5, import_s: 0.5, partial_load_s: 1.0, partial_warmup_s: 0.2, commit_load_s: 0.7, commit_warmup_s: 0.1, partial_cache: "hit", commit_cache: "miss" }],
    );
    assert.equal(summary.length, 2);
    assert.match(summary[0], /mediana 0,8 s/);
    assert.match(summary[1], /caché small sí, turbo no/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("voice Python runtime: postprocess.py, parakeet_engine.py, and voice_server.py socket protocol", (t) => {
  const probe = spawnSync("python3", ["--version"], { encoding: "utf8" });
  if (probe.status !== 0) {
    t.skip("python3 not available");
    return;
  }

  const pyScript = `
import json, os, socket, sys, tempfile, threading, time
sys.path.insert(0, sys.argv[1])

import postprocess
import parakeet_engine
import voice_server

# 1. postprocess.py: voseo restoration + case preservation + TSV rules
assert postprocess.restore_voseo("tenes que ver si PODES y Proba esto") == "tenés que ver si PODÉS y Probá esto"
rules = postprocess.load_rules("# comment\\n\\nherder\\tHerdr\\nmalformed_without_tab\\nthis cloud\\tThiscloud\\n")
assert postprocess.polish("tenes herder en this cloud", rules) == "tenés Herdr en Thiscloud"

# 2. parakeet_engine.py: thread parsing & missing model guard
assert parakeet_engine._parse_threads({}) == parakeet_engine.DEFAULT_THREADS
assert parakeet_engine._parse_threads({"PI_VOICE_PARAKEET_THREADS": "6"}) == 6
assert parakeet_engine._parse_threads({"PI_VOICE_PARAKEET_THREADS": "-2"}) == parakeet_engine.DEFAULT_THREADS
assert parakeet_engine._parse_threads({"PI_VOICE_PARAKEET_THREADS": "abc"}) == parakeet_engine.DEFAULT_THREADS
with tempfile.TemporaryDirectory() as empty_dir:
    try:
        parakeet_engine.load_parakeet(empty_dir)
        raise AssertionError("expected ValueError for missing model")
    except ValueError as err:
        assert "Missing predownloaded model" in str(err)

# 3. voice_server.py: meminfo parser, idle policy, flock exclusion, and Unix socket session
with tempfile.TemporaryDirectory() as tmp:
    meminfo = os.path.join(tmp, "meminfo")
    with open(meminfo, "w", encoding="utf-8") as fh:
        fh.write("MemTotal:       32000000 kB\\nMemAvailable:   20971520 kB\\n")
    gib = voice_server.mem_available_gib(meminfo)
    assert abs(gib - 20.0) < 0.01
    assert voice_server.idle_seconds({"PI_VOICE_IDLE_MINUTES": "2"}, mem_gib=4.0) == 120.0
    assert voice_server.idle_seconds({}, mem_gib=20.0) == voice_server.COMFORTABLE_IDLE_MINUTES * 60
    assert voice_server.idle_seconds({}, mem_gib=3.0) == voice_server.PRESSURE_IDLE_MINUTES * 60

    calls = [0]
    def reader():
        calls[0] += 1
        return 20.0
    pol = voice_server.idle_policy({}, mem_reader=reader, interval=60.0)
    assert pol() == voice_server.COMFORTABLE_IDLE_MINUTES * 60
    assert pol() == voice_server.COMFORTABLE_IDLE_MINUTES * 60
    assert calls[0] == 1

    lock_path = os.path.join(tmp, "server.lock")
    fd1 = voice_server.acquire(lock_path)
    assert fd1 is not None
    assert voice_server.acquire(lock_path) is None
    os.close(fd1)

    # Socket protocol: ready -> START/started -> AUDIO -> STOP/final/stopped + busy for 2nd client
    from types import SimpleNamespace
    class StubStream:
        def __init__(self):
            self._listeners = []
            self.samples = 0
        def add_listener(self, fn):
            self._listeners.append(fn)
        def start(self):
            pass
        def add_audio(self, audio, rate):
            assert rate == 16000
            self.samples += len(audio)
        def stop(self):
            return SimpleNamespace(lines=[SimpleNamespace(line_id=0, text="probando listo")])
        def close(self):
            pass

    class StubEngine:
        def create_stream(self, update_interval=0.5):
            return StubStream()
        def close(self):
            pass

    sock_path = os.path.join(tmp, "server.sock")
    listener = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    listener.bind(sock_path)
    listener.listen(16)
    server = voice_server.Server(listener, lambda: StubEngine(), idle=5.0)
    thread = threading.Thread(target=server.serve, daemon=True)
    thread.start()

    def read_msg(sock_file):
        line = sock_file.readline()
        assert line, "unexpected EOF from voice_server"
        return json.loads(line)

    c1 = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    c1.settimeout(3.0)
    c1.connect(sock_path)
    f1 = c1.makefile("r", encoding="utf-8")
    assert read_msg(f1)["kind"] == "ready"
    c1.sendall(b'{"op":"START","id":"s1"}\\n')
    assert read_msg(f1) == {"kind": "started", "id": "s1"}

    # Second concurrent client gets busy
    c2 = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    c2.settimeout(3.0)
    c2.connect(sock_path)
    f2 = c2.makefile("r", encoding="utf-8")
    assert read_msg(f2)["kind"] == "ready"
    c2.sendall(b'{"op":"START","id":"s2"}\\n')
    assert read_msg(f2)["kind"] == "busy"
    f2.close()
    c2.close()

    c1.sendall(b'{"op":"STOP","id":"s1"}\\n')
    m_final = read_msg(f1)
    m_stopped = read_msg(f1)
    assert m_final["kind"] == "final" and m_final["text"] == "probando listo"
    assert m_stopped == {"kind": "stopped", "id": "s1"}
    f1.close()
    c1.close()
    server.stopping.set()
    listener.close()
    thread.join(timeout=3.0)

print("PY_VOICE_TESTS_OK")
`;

  const res = spawnSync("python3", ["-c", pyScript, VOICE_DIR], { encoding: "utf8", timeout: 15000 });
  assert.equal(res.status, 0, `python voice tests failed:\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
  assert.match(res.stdout, /PY_VOICE_TESTS_OK/);
});

test("TMH-46 S4: herdr-voice-bridge loads telemetry.mjs and records F8 start timings to starts.jsonl safely", async () => {
  const { loadVoicePluginModules, recordVoiceStartTelemetry } = await import("../../runtime/herdr-voice-bridge.mjs");
  assert.equal(typeof recordVoiceStartTelemetry, "function");

  const mods = loadVoicePluginModules(VOICE_DIR);
  assert.equal(typeof mods.appendRecord, "function");
  assert.equal(typeof mods.stateDir, "function");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-voice-starts-"));
  try {
    const wrote = recordVoiceStartTelemetry({
      appendRecord: mods.appendRecord,
      stateDir: mods.stateDir,
      engine: "Parakeet TDT v3 · CPU",
      wait_s: 0.019,
      ok: true,
      env: { XDG_STATE_HOME: tmp },
      homeDir: tmp,
      nowIso: "2026-12-18T03:10:00.000Z",
    });
    assert.equal(wrote, true);
    const startsPath = path.join(tmp, "pi-voice", "starts.jsonl");
    const lines = fs.readFileSync(startsPath, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(lines.length, 1);
    assert.deepEqual(lines[0], {
      ts: "2026-12-18T03:10:00.000Z",
      engine: "Parakeet TDT v3 · CPU",
      wait_s: 0.019,
      ok: true,
    });

    // Fail-safe when telemetry helpers are absent or throw
    assert.equal(
      recordVoiceStartTelemetry({
        appendRecord: () => { throw new Error("disk full"); },
        stateDir: mods.stateDir,
        engine: "Parakeet",
        wait_s: 0.1,
        ok: false,
        env: { XDG_STATE_HOME: tmp },
        homeDir: tmp,
      }),
      false,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const bridgeSrc = fs.readFileSync(new URL("../../runtime/herdr-voice-bridge.mjs", import.meta.url), "utf8");
  assert.match(bridgeSrc, /started:\s*\(\s*\{\s*wait_s\s*,\s*ok\s*\}\s*\)\s*=>/);
});

test("TMH-52: voice dictation supports 15-minute takes consistently across bridge.py, controller.mjs, herdr-voice-bridge.mjs, and main.js with graceful stop", async () => {
  const ctrlMod = await import("../../extensions/thiscloud-herdr-voice/controller.mjs");
  const bridgeMod = await import("../../runtime/herdr-voice-bridge.mjs");
  const isoMod = await import("../../mods/thiscloud-gentle-panel/features/voice/voice-isolation.js");

  assert.equal(ctrlMod.MAX_TAKE_DURATION_MS, 900_000, "Controller take timer must be 15 minutes (900_000 ms)");
  assert.ok(ctrlMod.MAX_TRANSCRIPT_LINES >= 2048, "Controller must allow >= 2048 lines for long dictations");
  assert.ok(ctrlMod.MAX_TRANSCRIPT_CHARS >= 131072, "Controller must allow >= 128 KiB text for long dictations");

  assert.equal(bridgeMod.MAX_VOICE_TAKE_MS, 900_000, "herdr-voice-bridge soft limit must be 15 minutes (900_000 ms)");
  assert.ok(bridgeMod.VOICE_FINALIZE_GRACE_MS >= 15_000, "herdr-voice-bridge must grant >= 15s finalize grace");
  assert.ok(
    isoMod.VOICE_EXEC_TIMEOUT_MS >= bridgeMod.MAX_VOICE_TAKE_MS + bridgeMod.VOICE_FINALIZE_GRACE_MS,
    "main.js exec timeout must exceed voice bridge soft limit + finalize grace",
  );

  // Verify bridge.py accepts audio past 300s (e.g. 600s) and rejects only past 900s
  const pyCheck = `
import base64, sys
sys.path.insert(0, sys.argv[1])
import bridge

assert bridge.MAX_TAKE_SECONDS == 900, f"expected 900, got {bridge.MAX_TAKE_SECONDS}"

class FakeStream:
    def add_listener(self, fn): pass
    def start(self): pass
    def add_audio(self, samples, rate): pass
    def stop(self):
        class R: lines = []
        return R()
    def close(self): pass

class FakeEngine:
    def create_stream(self, update_interval=0.5): return FakeStream()
    def close(self): pass

events = []
b = bridge.Bridge(FakeEngine(), events.append)
b.handle({"op": "START", "id": "long1"})
pcm = base64.b64encode(b"\\x00\\x00" * 512).decode()
# Jump samples to 600s (well beyond old 300s cap) -> must succeed
b.samples = 16000 * 600
assert b.handle({"op": "AUDIO", "id": "long1", "pcm": pcm}) is True
# Jump past 900s -> must raise Duration limit
b.samples = 16000 * 900
try:
    b.handle({"op": "AUDIO", "id": "long1", "pcm": pcm})
    raise AssertionError("expected Duration limit")
except ValueError as e:
    assert "Duration limit" in str(e)
print("PY_LONG_TAKE_OK")
`;
  const pyRes = spawnSync("python3", ["-c", pyCheck, VOICE_DIR], { encoding: "utf8", timeout: 10000 });
  assert.equal(pyRes.status, 0, `bridge.py long take test failed:\n${pyRes.stdout}\n${pyRes.stderr}`);
  assert.match(pyRes.stdout, /PY_LONG_TAKE_OK/);

  // Verify herdr-voice-bridge.mjs triggers graceful stop on MAX_VOICE_TAKE_MS rather than hard aborting at 180s
  const bridgeSrc = fs.readFileSync(new URL("../../runtime/herdr-voice-bridge.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(bridgeSrc, /180_000/, "stale 3-minute hard cap must be removed from herdr-voice-bridge.mjs");
  assert.match(bridgeSrc, /MAX_VOICE_TAKE_MS/);
  assert.match(bridgeSrc, /VOICE_FINALIZE_GRACE_MS/);

  // Verify main.js uses VOICE_EXEC_TIMEOUT_MS instead of 190_000
  const mainSrc = fs.readFileSync(new URL("../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.doesNotMatch(mainSrc, /timeout:\s*190_000/, "stale 190s voice exec timeout must be replaced");
  assert.match(mainSrc, /timeout:\s*VOICE_EXEC_TIMEOUT_MS/);
});

test("TMH-53: zero-flicker stream carryover, orphan cleanup, native Herdr voice-replacements hot-reload, and Settings CRUD model", async () => {
  // 1. Live stream carryover prevents 8-second Parakeet window drops
  const bridgeMod = await import("../../runtime/herdr-voice-bridge.mjs");
  assert.equal(typeof bridgeMod.createVoiceStreamAccumulator, "function", "createVoiceStreamAccumulator must be exported");
  const acc = bridgeMod.createVoiceStreamAccumulator();
  const s1 = acc.push({
    kind: "partial",
    line: "0",
    text: "Bueno, lo que vamos a hacer es lo siguiente. Vamos a agarrar y vamos a generar un módulo dentro de disclosure.",
  });
  assert.equal(s1.length, 110);

  // Parakeet commits line 0 at an earlier pause -> MUST retain carryover suffix until line 1 arrives!
  const s2 = acc.push({
    kind: "final",
    line: "0",
    text: "Bueno, lo que vamos a hacer es lo siguiente.",
  });
  assert.ok(s2.includes("Bueno, lo que vamos a hacer es lo siguiente."), "committed prefix must stay intact");
  assert.ok(
    s2.includes("Vamos a agarrar y vamos a generar un módulo"),
    `expected carryover suffix to prevent flicker drop, got: ${s2}`,
  );

  // Once line 1 partial arrives, carryover clears immediately and real line 1 takes over
  const s3 = acc.push({
    kind: "partial",
    line: "1",
    text: "Vamos a agarrar y vamos a generar un módulo dentro de Thiscloud Center para poder",
  });
  assert.equal(
    s3,
    "Bueno, lo que vamos a hacer es lo siguiente. Vamos a agarrar y vamos a generar un módulo dentro de Thiscloud Center para poder",
  );

  // 2. Orphan voice file sweep cleans stale result/stop/cancel files while preserving active & state files
  assert.equal(typeof bridgeMod.cleanupStaleVoiceFiles, "function", "cleanupStaleVoiceFiles must be exported");
  const tmpSweep = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-voice-sweep-"));
  try {
    const staleResult = path.join(tmpSweep, "herdr-voice-result-old1.json");
    const staleStop = path.join(tmpSweep, "herdr-voice-stop-old1");
    const freshResult = path.join(tmpSweep, "herdr-voice-result-cur1.json");
    const stateFile = path.join(tmpSweep, "herdr-voice-state.json");
    fs.writeFileSync(staleResult, "{}");
    fs.writeFileSync(staleStop, "stop");
    fs.writeFileSync(freshResult, "{}");
    fs.writeFileSync(stateFile, "{}");
    const oldTime = new Date(Date.now() - 20 * 60_000);
    fs.utimesSync(staleResult, oldTime, oldTime);
    fs.utimesSync(staleStop, oldTime, oldTime);

    const removed = bridgeMod.cleanupStaleVoiceFiles(tmpSweep, {
      maxAgeMs: 10 * 60_000,
      keepPaths: [freshResult],
    });
    assert.equal(removed, 2);
    assert.equal(fs.existsSync(staleResult), false);
    assert.equal(fs.existsSync(staleStop), false);
    assert.equal(fs.existsSync(freshResult), true);
    assert.equal(fs.existsSync(stateFile), true);
  } finally {
    fs.rmSync(tmpSweep, { recursive: true, force: true });
  }

  // 3. Python native replacements: longest-phrase specificity + Herdr-native path + hot-reload on START
  const pyCheck = `
import os, sys, tempfile, time
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import bridge, postprocess

# Specificity: longer multi-word phrase must win even when listed AFTER shorter rule
rules = postprocess.load_rules("Disclose\\tThiscloud\\nDisclose Center\\tThiscloud Center\\nGeminai\\tGemini\\n")
out = postprocess.polish("vamos a armar Disclose Center con Disclose y Geminai", rules)
assert out == "vamos a armar Thiscloud Center con Thiscloud y Gemini", f"unexpected polish: {out!r}"

with tempfile.TemporaryDirectory() as td:
    herdr_home = Path(td) / "herdr-app"
    data_dir = herdr_home / "data"
    data_dir.mkdir(parents=True)
    native_tsv = data_dir / "thiscloud-voice-replacements.tsv"
    native_tsv.write_text("OpenI\\tOpenAI\\n", encoding="utf-8")

    env = {"HOME": td, "HERDR_APP_HOME": str(herdr_home)}
    paths = bridge.resolve_replacements_paths(env)
    assert paths[0] == native_tsv, f"expected native path first, got {paths}"

    class FakeStream:
        def add_listener(self, fn): pass
        def start(self): pass
        def close(self): pass
    class FakeEngine:
        replacements = ()
        def create_stream(self, update_interval=0.5): return FakeStream()

    eng = FakeEngine()
    bridge.configure(eng, env)
    assert postprocess.polish("usando OpenI hoy", eng.replacements) == "usando OpenAI hoy"

    # Mutate native TSV on disk and trigger Bridge START -> must hot-reload WITHOUT recreating engine!
    time.sleep(0.02)
    native_tsv.write_text("OpenI\\tOpenAI\\nHat GPT\\tChatGPT\\n", encoding="utf-8")
    os.utime(native_tsv, (time.time() + 2, time.time() + 2))
    b = bridge.Bridge(eng, lambda m: None, environ=env)
    b.handle({"op": "START", "id": "hot-1"})
    assert postprocess.polish("probando Hat GPT y OpenI", eng.replacements) == "probando ChatGPT y OpenAI"
    b.discard()

print("PY_NATIVE_REPLACEMENTS_OK")
`;
  const pyRes = spawnSync("python3", ["-c", pyCheck, VOICE_DIR], { encoding: "utf8", timeout: 10000 });
  assert.equal(pyRes.status, 0, `python native replacements test failed:\n${pyRes.stdout}\n${pyRes.stderr}`);
  assert.match(pyRes.stdout, /PY_NATIVE_REPLACEMENTS_OK/);

  // 4. Settings UI voice-replacements-model CRUD + live preview + preset merge + view/main wiring
  const vrMod = await import("../../mods/thiscloud-gentle-panel/features/voice/voice-replacements-model.js");
  assert.equal(vrMod.VOICE_REPLACEMENTS_FILENAME, "thiscloud-voice-replacements.tsv");
  assert.equal(
    vrMod.resolveVoiceReplacementsPath("/home/u/.config/herdr-app"),
    "/home/u/.config/herdr-app/data/thiscloud-voice-replacements.tsv",
  );

  const parsed = vrMod.parseVoiceReplacementsTsv("# Comentario\nGeminai\tGemini\nDisclose Center\tThiscloud Center\n");
  assert.equal(parsed.length, 2);
  assert.deepEqual(parsed[0], { from: "Geminai", to: "Gemini" });

  const upserted = vrMod.upsertVoiceReplacementRule(parsed, "hat gpt", "ChatGPT");
  assert.equal(upserted.ok, true);
  assert.equal(upserted.rules.length, 3);

  const merged = vrMod.mergeSuggestedVoiceReplacements(upserted.rules);
  assert.ok(merged.addedCount >= 35, `suggested dev/AI pack should add curated phonetic rules, got ${merged.addedCount}`);
  assert.equal(
    vrMod.applyVoiceReplacements(
      "Usamos MSP con un pront de Antropic, Cloud Code, Bridget, work trick, ConfiUI, Prosmox, apí, guía local y dictado por vos",
      merged.rules,
    ),
    "Usamos MCP con un prompt de Anthropic, Claude Code, Bridge, worktree, ComfyUI, Proxmox, API, IA local y dictado por voz",
  );
  // Zero false positives on real Spanish / HTTP words
  assert.equal(
    vrMod.applyVoiceReplacements("El header HTTP lo hago por vos con todo en la guía", merged.rules),
    "El header HTTP lo hago por vos con todo en la guía",
  );

  const serialized = vrMod.serializeVoiceReplacementsTsv(upserted.rules);
  assert.match(serialized, /Geminai\tGemini/);
  assert.match(serialized, /hat gpt\tChatGPT/);

  const removed = vrMod.removeVoiceReplacementRule(upserted.rules, "Geminai");
  assert.equal(removed.length, 2);

  const settingsViewSrc = fs.readFileSync(
    new URL("../../mods/thiscloud-gentle-panel/features/settings/settings-modal-view.js", import.meta.url),
    "utf8",
  );
  assert.match(settingsViewSrc, /settings-voice-replacements-card/);

  const mainSrc = fs.readFileSync(new URL("../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.match(mainSrc, /resolveVoiceReplacementsPath/);
  assert.match(mainSrc, /THISCLOUD_VOICE_REPLACEMENTS|--replacements/);
});

test("TMH-54: QuickJS OOM guard — voice polling throttled with pollInFlight + raw dedup and all mods cancel timers in close()", async () => {
  const isoMod = await import("../../mods/thiscloud-gentle-panel/features/voice/voice-isolation.js");
  const bridgeMod = await import("../../runtime/herdr-voice-bridge.mjs");

  assert.ok(
    typeof isoMod.VOICE_STATE_POLL_INTERVAL_MS === "number" && isoMod.VOICE_STATE_POLL_INTERVAL_MS >= 75,
    `expected VOICE_STATE_POLL_INTERVAL_MS >= 75, got ${isoMod.VOICE_STATE_POLL_INTERVAL_MS}`,
  );
  assert.ok(
    typeof bridgeMod.VOICE_LEVEL_PUBLISH_MS === "number" && bridgeMod.VOICE_LEVEL_PUBLISH_MS >= 70,
    `expected VOICE_LEVEL_PUBLISH_MS >= 70, got ${bridgeMod.VOICE_LEVEL_PUBLISH_MS}`,
  );

  const mainSrc = fs.readFileSync(new URL("../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.doesNotMatch(mainSrc, /cx\.timer\.every\(40\s*,/, "unguarded 40ms voice polling must be replaced with VOICE_STATE_POLL_INTERVAL_MS");
  assert.match(mainSrc, /cx\.timer\.every\(VOICE_STATE_POLL_INTERVAL_MS\s*,/);
  assert.match(mainSrc, /v\.pollInFlight/);
  assert.match(mainSrc, /raw === v\.lastStateRaw/);
  assert.match(mainSrc, /\n  close\(\)\s*\{/, "ThiscloudGentlePanel must implement close() to cancel timers on unmount/reload");
  assert.match(mainSrc, /this\.stopVoiceStatePolling\(\)/);
  assert.match(mainSrc, /liveSessionFiles/, "scheduleRefresh must only read companion/MCP JSON files belonging to live sessions");
  assert.match(mainSrc, /SHARED_FEED_CACHE\.lastRefreshAt/, "scheduleRefresh must deduplicate overlapping refreshes across panel/composer/rail views");

  const spacesSrc = fs.readFileSync(new URL("../../mods/thiscloud-sidebar/ui/spaces.js", import.meta.url), "utf8");
  assert.match(spacesSrc, /\n  close\(\)\s*\{/, "thiscloud-sidebar spaces view must cancel timers in close()");

  const agentsSrc = fs.readFileSync(new URL("../../mods/thiscloud-sidebar/ui/agents.js", import.meta.url), "utf8");
  assert.match(agentsSrc, /\n  close\(\)\s*\{/, "thiscloud-sidebar agents view must cancel timers in close()");

  const sidebarMainSrc = fs.readFileSync(new URL("../../mods/thiscloud-sidebar/main.js", import.meta.url), "utf8");
  assert.match(sidebarMainSrc, /\n  close\(\)\s*\{/, "ThiscloudSidebar root view must delegate close()");

  const tabsMainSrc = fs.readFileSync(new URL("../../mods/thiscloud-tabs/main.js", import.meta.url), "utf8");
  assert.match(tabsMainSrc, /\n  close\(\)\s*\{/, "ThiscloudTabs root view must cancel timers in close()");
});

test("TMH-55: herdr-voice-bridge finish() completes cleanly without spokenLines crash, logs takes.jsonl telemetry, and main.js surfaces stderr", async () => {
  const bridgeMod = await import("../../runtime/herdr-voice-bridge.mjs");
  const isoMod = await import("../../mods/thiscloud-gentle-panel/features/voice/voice-isolation.js");

  // 1. No stale spokenLines reference anywhere in herdr-voice-bridge.mjs
  const bridgeSrc = fs.readFileSync(new URL("../../runtime/herdr-voice-bridge.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(bridgeSrc, /\bspokenLines\b/, "stale spokenLines ReferenceError must be removed");

  // 2. streamAcc.clear() resets state cleanly
  const acc = bridgeMod.createVoiceStreamAccumulator();
  assert.equal(typeof acc.clear, "function", "createVoiceStreamAccumulator must expose clear()");
  assert.equal(acc.push({ kind: "partial", line: "0", text: "Hola mundo" }), "Hola mundo");
  acc.clear();
  assert.equal(acc.push({ kind: "partial", line: "1", text: "Nueva toma" }), "Nueva toma");

  // 3. recordVoiceTakeTelemetry writes privacy-safe takes.jsonl metrics
  assert.equal(typeof bridgeMod.recordVoiceTakeTelemetry, "function", "recordVoiceTakeTelemetry must be exported");
  const tmpTel = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-voice-take-tel-"));
  try {
    const mods = bridgeMod.loadVoicePluginModules(VOICE_DIR);
    const wrote = bridgeMod.recordVoiceTakeTelemetry({
      appendRecord: mods.appendRecord,
      stateDir: mods.stateDir,
      engine: "Parakeet TDT v3 · CPU",
      ok: true,
      cancelled: false,
      durationMs: 4320,
      chars: 86,
      exitCode: 0,
      error: null,
      env: { XDG_STATE_HOME: tmpTel },
      homeDir: tmpTel,
      nowIso: "2026-12-20T04:05:00.000Z",
    });
    assert.equal(wrote, true);
    const takesPath = path.join(tmpTel, "pi-voice", "takes.jsonl");
    const rows = fs.readFileSync(takesPath, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0], {
      ts: "2026-12-20T04:05:00.000Z",
      engine: "Parakeet TDT v3 · CPU",
      ok: true,
      cancelled: false,
      duration_ms: 4320,
      chars: 86,
      exit_code: 0,
      error: null,
    });
  } finally {
    fs.rmSync(tmpTel, { recursive: true, force: true });
  }

  // 4. formatVoiceBridgeStderrError extracts concise diagnostic without losing exit code
  assert.equal(typeof isoMod.formatVoiceBridgeStderrError, "function", "formatVoiceBridgeStderrError must be exported");
  assert.match(
    isoMod.formatVoiceBridgeStderrError("ReferenceError: spokenLines is not defined\n    at finish (file:///x.mjs:514:5)", 1),
    /ReferenceError: spokenLines is not defined/,
  );
  assert.equal(isoMod.formatVoiceBridgeStderrError("", 1), "Falló el dictado por voz (código 1)");

  // 5. End-to-end execution of herdr-voice-bridge.mjs finish() with a mock voice plugin
  const tmpRun = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-voice-e2e-"));
  try {
    const pluginDir = path.join(tmpRun, "fake-voice");
    const desktopDir = path.join(tmpRun, "agent", "desktop");
    const stateHome = path.join(tmpRun, "state");
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.mkdirSync(desktopDir, { recursive: true });
    fs.writeFileSync(path.join(pluginDir, "package.json"), JSON.stringify({ name: "fake-voice", type: "module" }));
    fs.writeFileSync(
      path.join(pluginDir, "telemetry.mjs"),
      `import fs from "node:fs"; import path from "node:path";
       export function stateDir(env = process.env) { return path.join(env.XDG_STATE_HOME, "pi-voice"); }
       export function appendRecord(file, rec) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, JSON.stringify(rec) + "\\n"); }`,
    );
    fs.writeFileSync(
      path.join(pluginDir, "engines.mjs"),
      `export function enginePolicy() { return { candidates: ["mock"] }; }
       export function engineRuntime() { return { root: "/tmp" }; }
       export class FallbackTransport {
         constructor(opts) { this.opts = opts; this.label = "MockEngine"; }
         async send() {}
         async close() {}
       }`,
    );
    fs.writeFileSync(path.join(pluginDir, "capture.mjs"), `export function capture() { return { stop() {} }; }`);
    fs.writeFileSync(path.join(pluginDir, "pvrecorder-resolve.mjs"), `export function resolvePvRecorder() { return { PvRecorder: null }; }`);
    fs.writeFileSync(
      path.join(pluginDir, "controller.mjs"),
      `export class Controller {
         constructor(opts) { this.opts = opts; }
         receive() {}
         fail() {}
         cancel() {}
         async toggle() {
           this.opts.started?.({ wait_s: 0.015, ok: true });
           this.opts.state?.("recording");
           this.opts.preview?.("Hola prueba final");
           setTimeout(() => this.opts.paste?.("Hola prueba final"), 30);
         }
       }`,
    );

    const stateFile = path.join(desktopDir, "herdr-voice-state.json");
    const stopFile = path.join(desktopDir, "herdr-voice-stop-e2e");
    const cancelFile = path.join(desktopDir, "herdr-voice-cancel-e2e");
    const resultFile = path.join(desktopDir, "herdr-voice-result-e2e.json");
    const activeFile = path.join(desktopDir, "herdr-voice-active.json");
    fs.writeFileSync(stopFile, "stop\n");

    const run = spawnSync(
      process.execPath,
      [
        path.resolve("runtime/herdr-voice-bridge.mjs"),
        "--plugin-dir", pluginDir,
        "--agent-dir", path.join(tmpRun, "agent"),
        "--state", stateFile,
        "--stop", stopFile,
        "--cancel", cancelFile,
        "--result", resultFile,
      ],
      {
        encoding: "utf8",
        timeout: 10000,
        env: { ...process.env, XDG_STATE_HOME: stateHome },
      },
    );
    assert.equal(run.status, 0, `bridge e2e failed (code=${run.status}):\nstdout=${run.stdout}\nstderr=${run.stderr}`);
    const out = JSON.parse(run.stdout.trim().split("\n").pop());
    assert.equal(out.ok, true);
    assert.equal(out.text, "Hola prueba final");
    assert.equal(fs.existsSync(resultFile), true, "resultFile must be written atomically");
    assert.equal(fs.existsSync(activeFile), false, "herdr-voice-active.json must be cleaned up on finish");
    assert.equal(fs.existsSync(stopFile), false, "stopFile must be cleaned up on finish");

    const takesPath = path.join(stateHome, "pi-voice", "takes.jsonl");
    assert.equal(fs.existsSync(takesPath), true, "takes.jsonl telemetry must be written on finish");
    const takeRow = JSON.parse(fs.readFileSync(takesPath, "utf8").trim().split("\n").pop());
    assert.equal(takeRow.ok, true);
    assert.equal(takeRow.chars, "Hola prueba final".length);
    assert.equal(takeRow.exit_code, 0);
    assert.equal(takeRow.error, null);
    assert.equal(JSON.stringify(takeRow).includes("Hola prueba final"), false, "takes.jsonl must never log private transcript text");
  } finally {
    fs.rmSync(tmpRun, { recursive: true, force: true });
  }

  // 6. main.js wires formatVoiceBridgeStderrError and logs stderr on non-zero exit
  const mainSrc = fs.readFileSync(new URL("../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.match(mainSrc, /formatVoiceBridgeStderrError/);
  assert.match(mainSrc, /res\?\.stderr/);
});

test("TMH-81 P3: voice_server releases RAM after 15m idle by default, bridge tunes update_interval to 0.8s with env override", async (t) => {
  const bridgeMod = await import("../../runtime/herdr-voice-bridge.mjs");
  assert.equal(bridgeMod.resolveDefaultVoiceIdleMinutes({}), "15");
  assert.equal(bridgeMod.resolveDefaultVoiceIdleMinutes({ PI_VOICE_IDLE_MINUTES: "30" }), "30");

  const py = spawnSync("python3", ["--version"], { encoding: "utf8" });
  if (py.status !== 0) {
    t.skip("python3 not available in test environment");
    return;
  }

  const script = `
import sys
sys.path.insert(0, ${JSON.stringify(VOICE_DIR)})
import voice_server
import bridge

assert voice_server.COMFORTABLE_IDLE_MINUTES == 15, f"got {voice_server.COMFORTABLE_IDLE_MINUTES}"
assert voice_server.DEFAULT_IDLE_MINUTES == 15, f"got {voice_server.DEFAULT_IDLE_MINUTES}"
assert voice_server.idle_seconds({}, mem_gib=32.0) == 900.0
assert voice_server.idle_seconds({"PI_VOICE_IDLE_MINUTES": "45"}, mem_gib=32.0) == 2700.0

assert bridge.DEFAULT_UPDATE_INTERVAL == 0.8, f"got {bridge.DEFAULT_UPDATE_INTERVAL}"
assert bridge.resolve_update_interval({}) == 0.8
assert bridge.resolve_update_interval({"PI_VOICE_UPDATE_INTERVAL": "1.2"}) == 1.2
assert bridge.resolve_update_interval({"PI_VOICE_UPDATE_INTERVAL": "0.01"}) == 0.25
assert bridge.resolve_update_interval({"PI_VOICE_UPDATE_INTERVAL": "99"}) == 3.0
assert bridge.resolve_update_interval({"PI_VOICE_UPDATE_INTERVAL": "bad"}) == 0.8

captured = []
class FakeStream:
    def add_listener(self, cb): pass
    def start(self): pass
    def close(self): pass
class FakeEngine:
    def create_stream(self, update_interval=0.5):
        captured.append(update_interval)
        return FakeStream()

b = bridge.Bridge(FakeEngine(), lambda _m: None, environ={"PI_VOICE_UPDATE_INTERVAL": "1.1"})
b.handle({"op": "START", "id": "t1"})
assert captured == [1.1], f"expected [1.1], got {captured}"
b.discard()
print("P3_VOICE_OK")
`;
  const res = spawnSync("python3", ["-c", script], { encoding: "utf8" });
  assert.equal(res.status, 0, `python check failed:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout, /P3_VOICE_OK/);
});

test("TMH-82: voice_server SERVER_SHUTDOWN refuses while busy, shuts down cleanly when idle, and cleans server.pid/server.sock", (t) => {
  const py = spawnSync("python3", ["--version"], { encoding: "utf8" });
  if (py.status !== 0) {
    t.skip("python3 not available in test environment");
    return;
  }

  const script = `
import json, os, socket, sys, tempfile, threading, time
sys.path.insert(0, ${JSON.stringify(VOICE_DIR)})
import voice_server

class FakeResult:
    lines = []

class FakeStream:
    def add_listener(self, cb): pass
    def start(self): pass
    def stop(self): return FakeResult()
    def close(self): pass

class FakeEngine:
    def create_stream(self, update_interval=0.8): return FakeStream()
    def close(self): pass

with tempfile.TemporaryDirectory(prefix="tmh82-vs-") as tmp:
    done = []
    def run_srv():
        code = voice_server.run(tmp, lambda: FakeEngine(), idle=60.0)
        done.append(code)
    th = threading.Thread(target=run_srv, daemon=True)
    th.start()

    sock_path = os.path.join(tmp, "server.sock")
    pid_path = os.path.join(tmp, "server.pid")
    for _ in range(50):
        if os.path.exists(sock_path) and os.path.exists(pid_path):
            break
        time.sleep(0.05)
    assert os.path.exists(sock_path), "server.sock missing"
    assert os.path.exists(pid_path), "server.pid missing"
    assert int(open(pid_path).read().strip()) == os.getpid()

    def recv_json(f):
        line = f.readline()
        assert line, "unexpected EOF"
        return json.loads(line)

    # 1. Start an active dictation take on client A
    c1 = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    c1.settimeout(3.0)
    c1.connect(sock_path)
    f1 = c1.makefile("rwb", buffering=0)
    assert recv_json(f1)["kind"] == "ready"
    f1.write(b'{"op":"START","id":"take1"}\\n')
    assert recv_json(f1)["kind"] == "started"

    # 2. Client B requests SERVER_SHUTDOWN while take1 is active -> must get busy & NOT stop
    c2 = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    c2.settimeout(3.0)
    c2.connect(sock_path)
    f2 = c2.makefile("rwb", buffering=0)
    assert recv_json(f2)["kind"] == "ready"
    f2.write(b'{"op":"SERVER_SHUTDOWN"}\\n')
    resp_busy = recv_json(f2)
    assert resp_busy["kind"] == "busy", f"expected busy, got {resp_busy}"
    f2.close(); c2.close()
    assert th.is_alive(), "server must stay alive during active take"

    # 3. End take1 cleanly
    f1.write(b'{"op":"CANCEL","id":"take1"}\\n')
    assert recv_json(f1)["kind"] == "cancelled"
    f1.close(); c1.close()

    # 4. Client C requests SERVER_SHUTDOWN while idle -> gets shutdown and server exits 0
    c3 = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    c3.settimeout(3.0)
    c3.connect(sock_path)
    f3 = c3.makefile("rwb", buffering=0)
    assert recv_json(f3)["kind"] == "ready"
    f3.write(b'{"op":"SERVER_SHUTDOWN"}\\n')
    resp_sd = recv_json(f3)
    assert resp_sd["kind"] == "shutdown", f"expected shutdown, got {resp_sd}"
    f3.close(); c3.close()

    th.join(timeout=3.0)
    assert not th.is_alive(), "server did not exit after SERVER_SHUTDOWN"
    assert done == [0], f"expected exit 0, got {done}"
    assert not os.path.exists(sock_path), "server.sock not removed"
    assert not os.path.exists(pid_path), "server.pid not removed"
    print("TMH82_VOICE_SHUTDOWN_OK")
`;
  const res = spawnSync("python3", ["-c", script], { encoding: "utf8" });
  assert.equal(res.status, 0, `python check failed:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout, /TMH82_VOICE_SHUTDOWN_OK/);
});

test("TMH-87 S2-S3: TinyASR native voice engine, Transport native command spawn, settings model, and attachment transcribe runner", async () => {
  // 1. engineRuntime & transportOptions for tinyasr (Linux + Windows)
  const tinyLinux = engineRuntime("tinyasr", {}, "/home/tester", "linux");
  assert.equal(tinyLinux.gpu, false);
  assert.equal(tinyLinux.native, true);
  assert.equal(tinyLinux.command, "/home/tester/.gentle-shell/voice-tinyasr/bin/thiscloud-tinyasr");
  assert.equal(tinyLinux.model, "/home/tester/.gentle-shell/voice-tinyasr/models");
  const tinyOpts = transportOptions(tinyLinux, { PI_VOICE_LANGUAGE: "en" });
  assert.equal(tinyOpts.command, tinyLinux.command);
  assert.deepEqual(tinyOpts.args, ["serve-stdio", "--models-dir", tinyLinux.model, "--lang", "en"]);
  assert.match(gpuStatus("tinyasr", () => false), /TinyASR/);

  const tinyWin = engineRuntime("tinyasr", { PI_VOICE_TINYASR_HOME: "C:\\Users\\dev\\.gentle-shell\\voice-tinyasr" }, "C:\\Users\\dev", "win32");
  assert.match(tinyWin.command, /thiscloud-tinyasr\.exe$/);

  // 2. Transport spawns native `command` + `args` directly without Python
  const spawnedCalls = [];
  const mockNative = makeMockChild();
  const trNative = new Transport({
    command: "/opt/tinyasr/bin/thiscloud-tinyasr",
    args: ["serve-stdio", "--models-dir", "/opt/tinyasr/models", "--lang", "es"],
    model: "/opt/tinyasr/models",
    engine: "tinyasr",
    spawnChild: (file, args, opts) => {
      spawnedCalls.push({ file, args, opts });
      return mockNative;
    },
    event: () => {},
    failure: () => {},
  });
  const startP = trNative.send({ op: "START", id: "nat1" });
  mockNative.stdout.write('{"kind":"ready"}\n');
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(spawnedCalls.length, 1);
  assert.equal(spawnedCalls[0].file, "/opt/tinyasr/bin/thiscloud-tinyasr");
  assert.deepEqual(spawnedCalls[0].args, ["serve-stdio", "--models-dir", "/opt/tinyasr/models", "--lang", "es"]);
  mockNative.stdout.write('{"kind":"started","id":"nat1"}\n');
  await startP;
  await trNative.close();

  // 3. voice-settings-model.js pure normalization + serialization
  const settingsMod = await import("../../mods/thiscloud-gentle-panel/features/voice/voice-settings-model.js");
  assert.deepEqual(settingsMod.normalizeVoiceSettings(null), {
    dictationEngine: "auto",
    transcribeEngine: "auto",
    language: "es",
  });
  const parsedSettings = settingsMod.parseVoiceSettingsJson(
    settingsMod.serializeVoiceSettingsJson({ dictationEngine: "tinyasr", transcribeEngine: "whisper", language: "en" }),
  );
  assert.deepEqual(parsedSettings, { dictationEngine: "tinyasr", transcribeEngine: "whisper", language: "en" });
  assert.deepEqual(settingsMod.parseVoiceSettingsJson("{invalid"), settingsMod.DEFAULT_VOICE_SETTINGS);

  // 4. herdr-voice-bridge.mjs applies persisted voice settings without overriding explicit env
  const bridgeMod = await import("../../runtime/herdr-voice-bridge.mjs");
  const envClean = {};
  bridgeMod.applyVoiceSettingsToEnv({ dictationEngine: "tinyasr", language: "pt" }, envClean);
  assert.equal(envClean.PI_VOICE_ENGINE, "tinyasr");
  assert.equal(envClean.PI_VOICE_LANGUAGE, "pt");
  const envExplicit = { PI_VOICE_ENGINE: "parakeet", PI_VOICE_LANGUAGE: "en" };
  bridgeMod.applyVoiceSettingsToEnv({ dictationEngine: "tinyasr", language: "es" }, envExplicit);
  assert.equal(envExplicit.PI_VOICE_ENGINE, "parakeet");
  assert.equal(envExplicit.PI_VOICE_LANGUAGE, "en");

  // 5. Attachment transcribe runner.mjs routes auto -> tinyasr when installed, falls back to whisper when absent
  const runnerMod = await import("../../extensions/thiscloud-herdr-transcribe/runner.mjs");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-tinyasr-runner-"));
  try {
    assert.equal(runnerMod.isTinyAsrReady(tmp, "linux"), false);
    assert.equal(runnerMod.resolveTranscribeEngine({ engine: "auto", tinyasrHome: tmp, platform: "linux" }), "whisper");

    fs.mkdirSync(path.join(tmp, "bin"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "models"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "bin", "thiscloud-tinyasr"), "");
    fs.writeFileSync(path.join(tmp, "models", "en-es-it-pt.tzf"), "");
    fs.writeFileSync(path.join(tmp, "models", "silero_vad.onnx"), "");

    assert.equal(runnerMod.isTinyAsrReady(tmp, "linux"), true);
    assert.equal(runnerMod.resolveTranscribeEngine({ engine: "auto", tinyasrHome: tmp, platform: "linux" }), "tinyasr");
    assert.equal(runnerMod.resolveTranscribeEngine({ engine: "whisper", tinyasrHome: tmp, platform: "linux" }), "whisper");

    const winLaunch = runnerMod.buildIsolatedTinyAsrTranscribeLaunch({
      binaryPath: "C:\\tinyasr\\bin\\thiscloud-tinyasr.exe",
      modelsDir: "C:\\tinyasr\\models",
      inputPath: "C:\\audio\\nota.ogg",
      outputPath: "C:\\out\\nota.md",
      statusPath: "C:\\out\\status.json",
      jobId: "tr_win_1",
      sessionId: "sess1",
      label: "Audio 1",
      mediaKind: "audio",
      language: "auto",
      platform: "win32",
    });
    assert.equal(winLaunch.command, "C:\\tinyasr\\bin\\thiscloud-tinyasr.exe");
    assert.equal(winLaunch.args[0], "transcribe-file");
    assert.ok(winLaunch.args.includes("--models-dir"));
    assert.ok(winLaunch.args.includes("--language"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
