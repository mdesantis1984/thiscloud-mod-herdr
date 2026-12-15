// Local timing telemetry shared with telemetry.py: JSON lines under the user's state directory.
// Entries hold timings and fixed labels only, never dictated text or error text. Failures are swallowed.
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';

export function stateDir(env, home) {
  if (env.XDG_STATE_HOME && isAbsolute(env.XDG_STATE_HOME)) return join(env.XDG_STATE_HOME, 'pi-voice');
  if (home && isAbsolute(home)) return join(home, '.local', 'state', 'pi-voice');
  return undefined;
}

export function appendRecord(path, entry, { maxBytes = 262144, keep = 200 } = {}) {
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    appendFileSync(path, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
    if (statSync(path).size > maxBytes) {
      const lines = readFileSync(path, 'utf8').split('\n').filter(Boolean).slice(-keep);
      writeFileSync(`${path}.tmp`, `${lines.join('\n')}\n`, { mode: 0o600 });
      renameSync(`${path}.tmp`, path);
    }
  } catch { /* telemetry must never break dictation */ }
}

export function readRecords(path, n) {
  let text;
  try { text = readFileSync(path, 'utf8'); } catch { return []; }
  const records = [];
  for (const line of text.split('\n')) {
    try { if (line) records.push(JSON.parse(line)); } catch { /* skip a torn line */ }
  }
  return records.slice(-n);
}

const seconds = (value) => value.toFixed(1).replace('.', ',');
const yesNo = (value) => (value === 'hit' ? 'sí' : 'no');
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** Spanish status lines from the F8 starts and the server loads; empty when there is nothing to say. */
export function summarize(starts, loads) {
  const lines = [];
  const waits = starts.filter(s => s.ok && Number.isFinite(s.wait_s)).map(s => s.wait_s);
  if (waits.length) {
    lines.push(`Arranque F8→Grabando: último ${seconds(waits.at(-1))} s · mediana ${seconds(median(waits))} s (${waits.length} ${waits.length === 1 ? 'toma' : 'tomas'})`);
  }
  const load = loads.findLast?.(l => l.ok && Number.isFinite(l.partial_load_s) && Number.isFinite(l.commit_load_s));
  if (load) {
    const pair = (a, b) => `${seconds(a ?? 0)}+${seconds(b ?? 0)}`;
    lines.push(`Última carga NPU: ${seconds(load.total_s ?? 0)} s (import ${seconds(load.import_s ?? 0)} · small ${pair(load.partial_load_s, load.partial_warmup_s)} · turbo ${pair(load.commit_load_s, load.commit_warmup_s)} · caché small ${yesNo(load.partial_cache)}, turbo ${yesNo(load.commit_cache)})`);
  }
  return lines;
}
