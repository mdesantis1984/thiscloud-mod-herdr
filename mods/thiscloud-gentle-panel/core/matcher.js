function isPositiveInt(v) {
  return typeof v === "number" && Number.isInteger(v) && v > 0;
}

export function normalizePath(p) {
  if (typeof p !== "string") return "";
  const trimmed = p.trim();
  if (!trimmed) return "";
  let out = trimmed.replace(/\\/g, "/");
  if (out !== "/" && !/^[a-zA-Z]:\/$/.test(out)) {
    out = out.replace(/\/+$/, "");
  }
  if (/^[A-Z]:\//.test(out)) {
    out = out[0].toLowerCase() + out.slice(1);
  }
  return out;
}

function snapshotPidSet(snapshot) {
  const id = snapshot?.identity;
  const pids = new Set();
  if (!id) return pids;
  if (isPositiveInt(id.pid)) pids.add(id.pid);
  if (isPositiveInt(id.ppid)) pids.add(id.ppid);
  if (Array.isArray(id.ancestors)) {
    for (const pid of id.ancestors) {
      if (isPositiveInt(pid)) pids.add(pid);
    }
  }
  return pids;
}

function updatedMs(snapshot) {
  const raw = snapshot?.updatedAt;
  if (typeof raw !== "string") return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

function pickBest(candidates) {
  if (!candidates.length) return null;
  if (candidates.length === 1) return candidates[0];
  return [...candidates].sort((a, b) => {
    const modeDiff = Number(b?.identity?.mode === "tui") - Number(a?.identity?.mode === "tui");
    if (modeDiff !== 0) return modeDiff;
    return updatedMs(b) - updatedMs(a);
  })[0];
}

/**
 * Matches the focused Herdr terminal/pane deterministically to a live Gentle Shell snapshot.
 *
 * Priority:
 *  1. Exact Herdr paneId (`identity.herdr.paneId === target.pane`)
 *  2. Exact foreground process PID (`target.foregroundPid` in snapshot pid/ppid/ancestors)
 *  3. Exact terminal shell PID (`target.terminalPid` in snapshot pid/ppid/ancestors)
 *  4. Exact normalized CWD / realCwd fallback (never prefix-matches sibling folders)
 */
export function matchSessionSnapshot(target, snapshots) {
  if (!target || !Array.isArray(snapshots) || !snapshots.length) {
    return { snapshot: null, matchBy: null };
  }

  if (typeof target.pane === "string" && target.pane) {
    const byPane = snapshots.filter((s) => s?.identity?.herdr?.paneId === target.pane);
    if (byPane.length) return { snapshot: pickBest(byPane), matchBy: "paneId" };
  }

  if (isPositiveInt(target.foregroundPid)) {
    const byFg = snapshots.filter((s) => snapshotPidSet(s).has(target.foregroundPid));
    if (byFg.length) return { snapshot: pickBest(byFg), matchBy: "foregroundPid" };
  }

  if (isPositiveInt(target.terminalPid)) {
    const byTerm = snapshots.filter((s) => snapshotPidSet(s).has(target.terminalPid));
    if (byTerm.length) return { snapshot: pickBest(byTerm), matchBy: "terminalPid" };
  }

  const targetPaths = new Set(
    [normalizePath(target.cwd), normalizePath(target.realCwd)].filter(Boolean),
  );
  if (targetPaths.size) {
    const excludedPids = new Set();
    if (target.excludeTerminalPids && typeof target.excludeTerminalPids[Symbol.iterator] === "function") {
      for (const pid of target.excludeTerminalPids) {
        if (isPositiveInt(pid) && pid !== target.terminalPid && pid !== target.foregroundPid) {
          excludedPids.add(pid);
        }
      }
    }
    const byCwd = snapshots.filter((s) => {
      if (excludedPids.size > 0) {
        const snapPids = snapshotPidSet(s);
        for (const pid of excludedPids) {
          if (snapPids.has(pid)) return false;
        }
      }
      const candidates = [
        normalizePath(s?.identity?.realCwd),
        normalizePath(s?.identity?.cwd),
        normalizePath(s?.project?.cwd),
      ].filter(Boolean);
      return candidates.some((c) => targetPaths.has(c));
    });
    if (byCwd.length) return { snapshot: pickBest(byCwd), matchBy: "cwd" };
  }

  return { snapshot: null, matchBy: null };
}
