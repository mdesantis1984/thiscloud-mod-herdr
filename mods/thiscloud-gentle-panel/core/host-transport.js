/**
 * Hexagonal HostTransport port & remote `{ on: machine }` RPC command builders for Herdr mods.
 *
 * Bridges local machine I/O (`readTextFile`, `writeTextFile`, `exec`) and remote Herdr machines
 * (`exec(..., { on: machine })`, `readTextFile(..., { on: machine })`) over Herdr's existing
 * multiplexed `herdr-core` SSH tunnel — zero extra SSH config, zero shell invocations, strict
 * per-machine isolation, and full compliance with Gentle Shell's `desktop-feed/v1` +
 * `desktop-action/v1` security contracts (`0600`, atomic rename, no symlink writes, never
 * creating missing inbox directories).
 */

import {
  parseBridgeCompanion,
  parseCommandsCatalogSnapshot,
  parseDesktopSnapshot,
  parseExtensionStatusesSnapshot,
  parseJobsStateSnapshot,
  parseMcpStateSnapshot,
} from "./feed.js";
import { parseTranscribeJobState } from "../features/voice/transcription-model.js";
import { isWindowsPath } from "./platform-exec.js";

/**
 * Extracts the Herdr remote machine name from a qualified address (`"192.168.71.2/t7"` -> `"192.168.71.2"`).
 * Returns `null` for local bare IDs (`"t7"`, `"p1"`).
 */
export function parseMachineFromAddress(address) {
  if (typeof address !== "string") return null;
  const trimmed = address.trim();
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx <= 0 || slashIdx >= trimmed.length - 1) return null;
  return trimmed.slice(0, slashIdx);
}

/**
 * Strips `<machine>/` prefix from a Herdr remote pane/terminal ID so it matches the bare
 * `$HERDR_PANE_ID` / `$HC_TERMINAL_ID` reported inside the remote machine's snapshot.
 */
export function stripMachinePrefix(id, machine = null) {
  if (typeof id !== "string") return id;
  const trimmed = id.trim();
  if (!machine) return trimmed;
  const prefix = `${machine}/`;
  return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed;
}

/**
 * Single-RPC batched remote snapshot & companion poller executed via
 * `exec("node", args, { on: machine, timeout: 6000 })` (zero shell).
 *
 * Discovers the remote user's `$HOME` and Gentle Shell agent roots, filters dead PIDs right
 * on the remote host (`process.kill(pid, 0)`), reads only live sessions' snapshots and
 * companions, and returns a single compact JSON payload + SHA-256 content digest.
 */
export function buildRemoteFeedPollCommand({ includeHeavy = true } = {}) {
  const code = `
import('node:fs').then(async (fs) => {
  const os = await import('node:os');
  const path = await import('node:path');
  const crypto = await import('node:crypto');
  const includeHeavy = process.argv[1] === '1';
  const homeDir = os.homedir();
  const roots = [];
  const seen = new Set();
  const norm = (p) => String(p || '').trim().replace(/\\\\/g, '/').replace(/\\/+$/, '');
  const pushRoot = (p) => {
    let r = norm(p);
    if (!r) return;
    if (r === '~') r = norm(homeDir);
    else if (r.startsWith('~/')) r = norm(homeDir) + r.slice(1);
    if (!(r.startsWith('/') || /^[A-Za-z]:\\//.test(r))) return;
    if (!seen.has(r) && roots.length < 8) { seen.add(r); roots.push(r); }
  };
  pushRoot(path.join(homeDir, '.gentle-shell', 'agent'));
  pushRoot(path.join(homeDir, '.pi', 'agent'));
  try {
    const cfgRaw = fs.readFileSync(path.join(homeDir, '.gentle-shell', 'config.json'), 'utf8');
    const cfg = JSON.parse(cfgRaw);
    if (typeof cfg?.home === 'string') pushRoot(cfg.home);
    if (cfg?.provisioned && typeof cfg.provisioned === 'object') {
      for (const dir of Object.keys(cfg.provisioned)) pushRoot(dir);
    }
  } catch {}
  try {
    for (const ent of fs.readdirSync(homeDir, { withFileTypes: true })) {
      if (ent.isDirectory() && ent.name.startsWith('.gentle-shell-')) {
        pushRoot(path.join(homeDir, ent.name, 'agent'));
      }
    }
  } catch {}

  const isAlive = (pid) => {
    if (!Number.isInteger(pid) || pid <= 0) return true;
    try { process.kill(pid, 0); return true; }
    catch (e) { return Boolean(e && e.code === 'EPERM'); }
  };
  const readBounded = (fp, maxBytes = 1048576) => {
    try {
      const st = fs.lstatSync(fp);
      if (st.isSymbolicLink() || !st.isFile() || st.size > maxBytes) return null;
      return fs.readFileSync(fp, 'utf8');
    } catch { return null; }
  };
  const sessionSlug = (sid) => {
    const t = String(sid || '').trim();
    if (!t) return '';
    if (/^[A-Za-z0-9_-]{1,128}$/.test(t)) return t;
    return crypto.createHash('sha256').update(t).digest('hex');
  };

  const rawSnapshots = [];
  const liveFiles = new Set();
  const liveTranscribeMap = new Map();
  for (const root of roots) {
    const sDir = path.join(root, 'desktop', 'sessions');
    let names = [];
    try { names = fs.readdirSync(sDir).filter((n) => n.endsWith('.json') && !n.startsWith('.')).slice(0, 64); } catch { continue; }
    for (const name of names) {
      const fp = path.join(sDir, name);
      const raw = readBounded(fp);
      if (!raw) continue;
      try {
        const j = JSON.parse(raw);
        if (!j || typeof j !== 'object' || !j.identity) continue;
        if (!isAlive(j.identity.pid)) continue;
        if (typeof j.identity.agentDir !== 'string' || !j.identity.agentDir.trim()) j.identity.agentDir = root;
        rawSnapshots.push({ fileName: name, sourcePath: norm(fp), raw: JSON.stringify(j) });
        liveFiles.add(name);
        const sid = typeof j.identity.sessionId === 'string' ? j.identity.sessionId.trim() : '';
        if (sid) {
          const dSlug = sessionSlug(sid);
          if (dSlug) liveFiles.add(dSlug + '.json');
          const trSlug = sid.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
          if (trSlug) {
            liveFiles.add(trSlug + '.json');
            liveTranscribeMap.set(trSlug, sid);
          }
          if (dSlug && dSlug !== trSlug) liveTranscribeMap.set(dSlug, sid);
        }
      } catch {}
    }
  }

  const readBucket = (relSub) => {
    const out = [];
    if (liveFiles.size === 0) return out;
    for (const root of roots) {
      const dir = path.join(root, 'desktop', relSub);
      let names = [];
      try { names = fs.readdirSync(dir).filter((n) => liveFiles.has(n)); } catch { continue; }
      for (const name of names) {
        const raw = readBounded(path.join(dir, name));
        if (raw) out.push(raw);
      }
    }
    return out;
  };

  const companions = readBucket('bridge');
  const extensionStatuses = readBucket('thiscloud-statuses');
  const commandsCatalogs = readBucket('thiscloud-commands');
  const mcpStates = includeHeavy ? readBucket('thiscloud-mcp') : [];
  const jobsStates = includeHeavy ? readBucket('thiscloud-jobs') : [];
  const transcribe = {};
  if (includeHeavy && liveTranscribeMap.size > 0) {
    for (const root of roots) {
      for (const [slug, sid] of liveTranscribeMap.entries()) {
        const tDir = path.join(root, 'desktop', 'thiscloud-transcribe', slug);
        let names = [];
        try { names = fs.readdirSync(tDir).filter((n) => n.endsWith('.json')).slice(0, 20); } catch { continue; }
        for (const n of names) {
          const raw = readBounded(path.join(tDir, n), 131072);
          if (!raw) continue;
          if (!transcribe[sid]) transcribe[sid] = [];
          transcribe[sid].push(raw);
        }
      }
    }
  }

  const payload = {
    ok: true,
    homeDir: norm(homeDir),
    roots,
    snapshots: rawSnapshots,
    companions,
    extensionStatuses,
    commandsCatalogs,
    mcpStates,
    jobsStates,
    transcribe,
  };
  const body = JSON.stringify(payload);
  const digest = crypto.createHash('sha256').update(body).digest('hex').slice(0, 16);
  payload.digest = digest;
  process.stdout.write(JSON.stringify(payload));
});`.trim();

  return {
    command: "node",
    args: ["-e", code, "--", includeHeavy ? "1" : "0"],
  };
}

/**
 * Parses the stdout produced by `buildRemoteFeedPollCommand` into typed snapshot & companion
 * structures tagged with `_machine: machine` so remote data is strictly isolated from local state.
 */
export function parseRemoteFeedPollOutput(stdout, machine) {
  const empty = {
    ok: false,
    machine: machine ?? null,
    homeDir: "",
    roots: [],
    digest: "",
    snapshots: [],
    companions: new Map(),
    extensionStatuses: new Map(),
    commandsCatalogs: new Map(),
    mcpStates: new Map(),
    jobsStates: new Map(),
    transcribeBySession: new Map(),
  };
  if (typeof stdout !== "string" || !stdout.trim()) return empty;
  let raw;
  try {
    raw = JSON.parse(stdout.trim());
  } catch {
    return empty;
  }
  if (!raw || typeof raw !== "object" || raw.ok !== true) return empty;

  const snapshots = [];
  for (const item of Array.isArray(raw.snapshots) ? raw.snapshots : []) {
    const snap = parseDesktopSnapshot(item?.raw ?? null);
    if (!snap) continue;
    snap.sourcePath = typeof item.sourcePath === "string" ? item.sourcePath : null;
    snap._fileName = typeof item.fileName === "string" ? item.fileName : null;
    snap._machine = machine ?? null;
    snapshots.push(snap);
  }

  const companions = new Map();
  for (const text of Array.isArray(raw.companions) ? raw.companions : []) {
    const parsed = parseBridgeCompanion(text);
    if (parsed?.sessionId) companions.set(parsed.sessionId, parsed);
  }

  const extensionStatuses = new Map();
  for (const text of Array.isArray(raw.extensionStatuses) ? raw.extensionStatuses : []) {
    const parsed = parseExtensionStatusesSnapshot(text);
    if (parsed?.sessionId) extensionStatuses.set(parsed.sessionId, parsed);
  }

  const commandsCatalogs = new Map();
  for (const text of Array.isArray(raw.commandsCatalogs) ? raw.commandsCatalogs : []) {
    const parsed = parseCommandsCatalogSnapshot(text);
    if (parsed?.sessionId) commandsCatalogs.set(parsed.sessionId, parsed);
  }

  for (const snap of snapshots) {
    const sid = snap?.identity?.sessionId;
    const cat = sid ? commandsCatalogs.get(sid) : null;
    if (cat && Array.isArray(cat.commands)) {
      snap.thiscloudCommands = cat.commands;
    }
  }

  const mcpStates = new Map();
  for (const text of Array.isArray(raw.mcpStates) ? raw.mcpStates : []) {
    const parsed = parseMcpStateSnapshot(text);
    if (parsed?.sessionId) mcpStates.set(parsed.sessionId, parsed);
  }

  const jobsStates = new Map();
  for (const text of Array.isArray(raw.jobsStates) ? raw.jobsStates : []) {
    const parsed = parseJobsStateSnapshot(text);
    if (parsed?.sessionId) jobsStates.set(parsed.sessionId, parsed);
  }

  const transcribeBySession = new Map();
  if (raw.transcribe && typeof raw.transcribe === "object") {
    for (const [sid, rawJobs] of Object.entries(raw.transcribe)) {
      if (!Array.isArray(rawJobs) || rawJobs.length === 0) continue;
      const parsedJobs = [];
      const seenJobIds = new Set();
      for (const entry of rawJobs) {
        const normalized = typeof entry === "string"
          ? parseTranscribeJobState(entry)
          : parseTranscribeJobState(JSON.stringify(entry));
        if (normalized && !seenJobIds.has(normalized.jobId)) {
          seenJobIds.add(normalized.jobId);
          parsedJobs.push(normalized);
        }
      }
      if (parsedJobs.length > 0) {
        transcribeBySession.set(sid, parsedJobs);
      }
    }
  }

  return {
    ok: true,
    machine: machine ?? null,
    homeDir: typeof raw.homeDir === "string" ? raw.homeDir : "",
    roots: Array.isArray(raw.roots) ? raw.roots : [],
    digest: typeof raw.digest === "string" ? raw.digest : "",
    snapshots,
    companions,
    extensionStatuses,
    commandsCatalogs,
    mcpStates,
    jobsStates,
    transcribeBySession,
  };
}

/**
 * Builds a shell-free Node command that atomically writes a UTF-8 file with `0600` permissions
 * on a remote machine, honoring `docs/desktop-feed.md` security invariants:
 * - Refuses symlink targets and symlink parent directories (`unsafe_file`).
 * - When `requireParentDir` is true, refuses if the parent folder is absent (`no_inbox`) and
 *   NEVER creates it.
 * - Enforces optional `maxBytes` cap (`too_large`).
 * - Passes content base64-encoded via `process.argv` so quoting/newlines never break across OSes.
 */
const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/**
 * Pure-JS UTF-8 -> Base64 encoder that works identically in Herdr QuickJS (where Node's
 * global `Buffer` is NOT present) and in Node.js, including emojis and surrogate pairs.
 */
export function utf8ToBase64(input) {
  const str = String(input ?? "");
  const bytes = [];
  for (let i = 0; i < str.length; i += 1) {
    let cp = str.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      } else {
        cp = 0xfffd;
      }
    } else if (cp >= 0xdc00 && cp <= 0xdfff) {
      cp = 0xfffd;
    }
    if (cp < 0x80) {
      bytes.push(cp);
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const hasB = i + 1 < bytes.length;
    const hasC = i + 2 < bytes.length;
    const b = hasB ? bytes[i + 1] : 0;
    const c = hasC ? bytes[i + 2] : 0;
    const triplet = (a << 16) | (b << 8) | c;
    out += BASE64_ALPHABET[(triplet >> 18) & 0x3f];
    out += BASE64_ALPHABET[(triplet >> 12) & 0x3f];
    out += hasB ? BASE64_ALPHABET[(triplet >> 6) & 0x3f] : "=";
    out += hasC ? BASE64_ALPHABET[triplet & 0x3f] : "=";
  }
  return out;
}

const MAX_SINGLE_ARGV_CHUNK = 48_000;

export function buildRemoteAtomicWriteCommand(
  targetPath,
  content,
  { requireParentDir = false, maxBytes = 0, createOnly = false } = {},
) {
  const b64 = utf8ToBase64(content);
  const chunks = [];
  for (let i = 0; i < b64.length; i += MAX_SINGLE_ARGV_CHUNK) {
    chunks.push(b64.slice(i, i + MAX_SINGLE_ARGV_CHUNK));
  }
  if (chunks.length === 0) chunks.push("");
  const code = `
import('node:fs').then(async (fs) => {
  const path = await import('node:path');
  const crypto = await import('node:crypto');
  const [target, reqParent, maxB, createOnlyFlag, ...b64Parts] = process.argv.slice(1);
  const buf = Buffer.from(b64Parts.join(''), 'base64');
  const cap = Number(maxB) || 0;
  if (cap > 0 && buf.length > cap) { console.error('too_large'); process.exit(1); }
  const dir = path.dirname(target);
  try {
    const dst = fs.lstatSync(dir);
    if (dst.isSymbolicLink() || !dst.isDirectory()) { console.error('unsafe_file'); process.exit(1); }
  } catch {
    if (reqParent === '1') { console.error('no_inbox'); process.exit(1); }
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  let targetExists = false;
  try {
    const tst = fs.lstatSync(target);
    if (tst.isSymbolicLink()) { console.error('unsafe_file'); process.exit(1); }
    targetExists = true;
  } catch {}
  if (createOnlyFlag === '1' && targetExists) { console.error('already_exists'); process.exit(1); }
  const tmp = path.join(dir, '.tmp-' + process.pid + '-' + crypto.randomBytes(4).toString('hex'));
  try {
    const fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
    try {
      fs.writeFileSync(fd, buf);
    } finally {
      fs.closeSync(fd);
    }
    try { fs.chmodSync(tmp, 0o600); } catch {}
    if (createOnlyFlag === '1') {
      try { fs.lstatSync(target); fs.unlinkSync(tmp); console.error('already_exists'); process.exit(1); } catch {}
    }
    fs.renameSync(tmp, target);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
});`.trim();
  return {
    command: "node",
    args: [
      "-e",
      code,
      "--",
      String(targetPath),
      requireParentDir ? "1" : "0",
      String(maxBytes || 0),
      createOnly ? "1" : "0",
      ...chunks,
    ],
  };
}

/**
 * Hexagonal transport port wrapping Herdr's `readTextFile`, `writeTextFile`, and `exec`
 * transparently for either the local computer (`machine === null`) or a remote Herdr machine
 * (`machine !== null`, routed via `{ on: machine }`).
 */
export function createHostTransport({ machine = null, readTextFile, writeTextFile, exec } = {}) {
  const host = typeof machine === "string" && machine.trim() ? machine.trim() : null;
  const isRemote = Boolean(host);

  const readText = (filePath) =>
    readTextFile(filePath, host ? { on: host } : undefined);

  const execCmd = (command, args = [], opts = {}) =>
    exec(command, args, host ? { ...opts, on: host } : opts);

  const writeTextAtomic = async (filePath, text, opts = {}) => {
    if (!host) {
      return writeTextFile(filePath, text, opts.expected ?? null);
    }
    const normPath = String(filePath).replace(/\\/g, "/");
    const isInbox = Boolean(opts.requireParentDir) || normPath.includes("/desktop/inbox/");
    const maxBytes = typeof opts.maxBytes === "number" ? opts.maxBytes : (isInbox ? 16384 : 0);
    const createOnly = opts.expected === null;
    const rawStr = String(text ?? "");

    // Stream large payloads (> 20 KiB base64) across chunked temp-file writes + atomic rename
    // on ALL remote platforms (Windows 32 KiB CreateProcess cap AND Linux/macOS ARG_MAX/SSH frame limits).
    const fullB64 = utf8ToBase64(rawStr);
    if (fullB64.length > 20_000) {
      const pad = fullB64.endsWith("==") ? 2 : (fullB64.endsWith("=") ? 1 : 0);
      const byteLen = Math.floor((fullB64.length * 3) / 4) - pad;
      if (maxBytes > 0 && byteLen > maxBytes) {
        throw new Error("too_large");
      }
      const chunkLen = isWindowsPath(filePath) ? 16_000 : 48_000;
      const randA = Math.random().toString(36).slice(2, 10);
      const randB = Math.random().toString(36).slice(2, 10);
      const tmpTag = `.tmp-${Date.now().toString(36)}-${randA}${randB}`;
      const slash = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"));
      const tmpPath = slash >= 0 ? `${filePath.slice(0, slash + 1)}${tmpTag}` : tmpTag;
      const appendCode = `import('node:fs').then(async(fs)=>{const path=await import('node:path');const[p,b,m,rp]=process.argv.slice(1);const buf=Buffer.from(b,'base64');if(m==='init'){const dir=path.dirname(p);try{const dst=fs.lstatSync(dir);if(dst.isSymbolicLink()||!dst.isDirectory()){console.error('unsafe_file');process.exit(1)}}catch{if(rp==='1'){console.error('no_inbox');process.exit(1)}fs.mkdirSync(dir,{recursive:true,mode:0o700})}const fd=fs.openSync(p,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL,0o600);try{fs.writeFileSync(fd,buf)}finally{fs.closeSync(fd)}try{fs.chmodSync(p,0o600)}catch{}}else{const st=fs.lstatSync(p);if(st.isSymbolicLink()||!st.isFile()){console.error('unsafe_file');process.exit(1)}fs.appendFileSync(p,buf)}});`;
      let initCreated = false;
      try {
        for (let off = 0; off < fullB64.length; off += chunkLen) {
          const part = fullB64.slice(off, off + chunkLen);
          const mode = off === 0 ? "init" : "append";
          const r = await exec("node", ["-e", appendCode, "--", tmpPath, part, mode, isInbox ? "1" : "0"], { on: host, timeout: opts.timeout ?? 8000 });
          if (!r || r.code !== 0) throw new Error((r?.stderr || "").trim() || "remote_chunk_write_failed");
          if (off === 0) initCreated = true;
        }
        const finishCode = `import('node:fs').then((fs)=>{const[src,dst,co]=process.argv.slice(1);const sst=fs.lstatSync(src);if(sst.isSymbolicLink()||!sst.isFile()){console.error('unsafe_file');process.exit(1)}let exists=false;let dstIsSym=false;try{const st=fs.lstatSync(dst);dstIsSym=st.isSymbolicLink();exists=true}catch{}if(dstIsSym){try{fs.unlinkSync(src)}catch{}console.error('unsafe_file');process.exit(1)}if(co==='1'&&exists){try{fs.unlinkSync(src)}catch{}console.error('already_exists');process.exit(1)}fs.renameSync(src,dst)});`;
        const fin = await exec("node", ["-e", finishCode, "--", tmpPath, filePath, createOnly ? "1" : "0"], { on: host, timeout: opts.timeout ?? 8000 });
        if (!fin || fin.code !== 0) throw new Error((fin?.stderr || "").trim() || "remote_rename_failed");
        return null;
      } catch (err) {
        if (initCreated) {
          const rmCode = `import('node:fs').then((fs)=>{try{fs.unlinkSync(process.argv[1])}catch{}});`;
          await exec("node", ["-e", rmCode, "--", tmpPath], { on: host, timeout: 2500 }).catch(() => {});
        }
        throw err;
      }
    }

    const cmd = buildRemoteAtomicWriteCommand(filePath, rawStr, {
      requireParentDir: isInbox,
      maxBytes,
      createOnly,
    });
    const res = await exec(cmd.command, cmd.args, { on: host, timeout: opts.timeout ?? 6000 });
    if (!res || res.code !== 0) {
      throw new Error((res?.stderr || "").trim() || `remote_write_failed (exit ${res?.code ?? "?"})`);
    }
    return null;
  };

  /**
   * Drop-in adapter matching Herdr's `writeTextFile(path, text, expected)` signature
   * so existing action dispatchers in `core/actions.js` work identically on remote hosts.
   */
  const writeTextFileCompat = (filePath, text, expected = null) =>
    writeTextAtomic(filePath, text, { expected });

  return {
    machine: host,
    isRemote,
    readText,
    writeTextAtomic,
    writeTextFileCompat,
    execCmd,
  };
}

/**
 * Resolves the Herdr command needed to launch a local-host CLI tool tab
 * (bootstrap installer, offline voice setup, local `gh auth login`) so it NEVER
 * accidentally executes local host paths inside a remote SSH space.
 */
export function resolveLocalHostTabAction({
  spaces = [],
  activeSpaceId = null,
  name = "",
  argv = [],
  fallbackFolder = "",
} = {}) {
  const list = Array.isArray(spaces) ? spaces : [];
  const isLocalSpace = (s) => Boolean(s && s.id && !s.machine);
  const activeSpace = activeSpaceId ? list.find((s) => s?.id === activeSpaceId) : null;
  const targetLocalSpace = isLocalSpace(activeSpace)
    ? activeSpace
    : list.find(isLocalSpace) ?? null;

  if (targetLocalSpace) {
    const args = {
      space: targetLocalSpace.id,
      name,
      argv,
      focus: true,
    };
    const localFolder = targetLocalSpace.folder || fallbackFolder;
    if (localFolder && (!activeSpace || activeSpace.id !== targetLocalSpace.id || activeSpace.machine)) {
      args.folder = localFolder;
    }
    return {
      command: "tab.new",
      args,
      openedInLocalSpace: true,
      createdSpace: false,
    };
  }
  return {
    command: "space.new",
    args: {
      name: name || "Local",
      machine: "",
      folder: fallbackFolder || ".",
      argv,
    },
    openedInLocalSpace: true,
    createdSpace: true,
  };
}
