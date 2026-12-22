// Hexagonal Jobs UI model (`JobsPort`): unifies multiple background job providers
// (`GentleJobsAdapter`, `TranscribeJobsAdapter`, and arbitrary `customAdapters`)
// into one normalized card model driven purely by explicit capability flags.

export const JOB_INSPECTOR_SIZE_LIMITS = {
  minWidth: 420,
  minHeight: 320,
  defaultWidth: 680,
  defaultHeight: 500,
  maxMargin: 36,
};

export function formatJobElapsed(ms) {
  const safeMs = typeof ms === "number" && Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const totalSec = Math.floor(safeMs / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const remSec = totalSec % 60;
  if (mins < 60) return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  return remMin > 0 ? `${hrs}h ${remMin}m` : `${hrs}h`;
}

function normalizePreviewLine(raw, maxLen = 140) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/[\r\n\t]+/g, " ").trim();
  if (!cleaned) return null;
  return cleaned.length <= maxLen ? cleaned : `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function normalizeCapabilities(raw, fallback = {}) {
  return {
    inspectOutput: raw?.inspectOutput ?? fallback.inspectOutput ?? true,
    pause: Boolean(raw?.pause ?? fallback.pause ?? false),
    resume: Boolean(raw?.resume ?? fallback.resume ?? false),
    cancel: Boolean(raw?.cancel ?? fallback.cancel ?? false),
    rerun: raw?.rerun ?? fallback.rerun ?? false,
  };
}

function isActiveJobStatus(status) {
  return (
    status === "running" ||
    status === "paused" ||
    status === "starting" ||
    status === "loading_model" ||
    status === "transcribing" ||
    status === "queued"
  );
}

function computeStatusDisplay(job, nowMs) {
  const status = String(job.status || "running").toLowerCase();
  const isPaused = status === "paused" || Boolean(job.paused);
  const isRunning = !isPaused && isActiveJobStatus(status);
  const isCompleted = status === "exited" && (job.exitCode === 0 || job.exitCode === null || job.exitCode === undefined) || status === "done";
  const isFailed = status === "failed" || status === "error" || (status === "exited" && typeof job.exitCode === "number" && job.exitCode !== 0);
  const isStopped = status === "stopped" || status === "cancelled" || status === "canceled";

  let elapsedMs = typeof job.elapsedMs === "number" && Number.isFinite(job.elapsedMs) ? job.elapsedMs : null;
  if (elapsedMs === null && typeof job.startedAt === "number" && Number.isFinite(job.startedAt)) {
    const end = typeof job.endedAt === "number" && Number.isFinite(job.endedAt) ? job.endedAt : nowMs;
    elapsedMs = Math.max(0, end - job.startedAt);
  } else if (isRunning && typeof job.startedAt === "number" && Number.isFinite(job.startedAt)) {
    elapsedMs = Math.max(elapsedMs ?? 0, nowMs - job.startedAt);
  }

  let glyph = "●";
  if (isPaused) glyph = "⏸";
  else if (isCompleted) glyph = "✓";
  else if (isFailed) glyph = "✕";
  else if (isStopped) glyph = "■";

  let statusText = "Corriendo";
  if (isPaused) statusText = "Pausado";
  else if (job.stopping) statusText = "Deteniendo…";
  else if (status === "starting") statusText = "Iniciando";
  else if (status === "loading_model") statusText = "Cargando modelo";
  else if (status === "transcribing") statusText = typeof job.percent === "number" ? `${Math.round(job.percent)}%` : "Transcribiendo";
  else if (isCompleted) statusText = job.exitCode === 0 ? "OK (0)" : "Listo";
  else if (isFailed) statusText = typeof job.exitCode === "number" ? `Error (${job.exitCode})` : "Error";
  else if (isStopped) statusText = "Cancelado";

  return {
    effectiveStatus: isPaused ? "paused" : status,
    isPaused,
    isRunning,
    isActive: isRunning || isPaused,
    isCompleted,
    isFailed,
    isStopped,
    glyph,
    statusText,
    elapsedMs: elapsedMs ?? 0,
    elapsedText: elapsedMs !== null ? formatJobElapsed(elapsedMs) : "",
  };
}

/**
 * Built-in Adapter 1: Gentle Shell / Gentle Pi background jobs (`desktop-feed/v1`
 * gracefully merged with enriched `thiscloud.jobs-state/v1` when available).
 */
export function normalizeGentleSnapshotJobs(snapshot, jobsState, nowMs = Date.now()) {
  const byId = new Map();

  // Base layer: official desktop-feed/v1 snapshot.jobs (works even without sidecar extension).
  const running = Array.isArray(snapshot?.jobs?.running) ? snapshot.jobs.running : [];
  const recent = Array.isArray(snapshot?.jobs?.recent) ? snapshot.jobs.recent : [];

  for (const r of recent) {
    if (!r || typeof r.id !== "string") continue;
    byId.set(r.id, {
      id: r.id,
      source: "gentle-pi",
      sourceLabel: "bash",
      kind: "command",
      label: r.label || r.id,
      status: r.status || "exited",
      paused: false,
      stopping: false,
      startedAt: typeof r.startedAt === "number" ? r.startedAt : null,
      endedAt: typeof r.endedAt === "number" ? r.endedAt : null,
      elapsedMs: typeof r.elapsedMs === "number" ? r.elapsedMs : null,
      exitCode: typeof r.exitCode === "number" ? r.exitCode : null,
      outputPath: null,
      networkWarning: false,
      timeoutWarning: false,
      capabilities: {
        inspectOutput: true,
        pause: false,
        resume: false,
        cancel: r.status === "running",
        rerun: true,
      },
    });
  }

  for (const r of running) {
    if (!r || typeof r.id !== "string") continue;
    byId.set(r.id, {
      id: r.id,
      source: "gentle-pi",
      sourceLabel: "bash",
      kind: "command",
      label: r.label || r.id,
      status: "running",
      paused: false,
      stopping: false,
      startedAt: typeof r.startedAt === "number" ? r.startedAt : null,
      endedAt: null,
      elapsedMs: typeof r.elapsedMs === "number" ? r.elapsedMs : null,
      exitCode: null,
      outputPath: null,
      networkWarning: false,
      timeoutWarning: false,
      capabilities: {
        inspectOutput: true,
        pause: false,
        resume: false,
        cancel: true,
        rerun: true,
      },
    });
  }

  // Enriched layer: thiscloud-herdr-jobs.js state (PGID pause/resume, outputPath, monitor kind, warnings).
  const enrichedList = Array.isArray(jobsState?.jobs) ? jobsState.jobs : [];
  for (const e of enrichedList) {
    if (!e || typeof e.id !== "string") continue;
    const prev = byId.get(e.id) || {};
    const mergedStatus = e.paused ? "paused" : (e.status || prev.status || "running");
    const isAct = isActiveJobStatus(mergedStatus);
    byId.set(e.id, {
      ...prev,
      id: e.id,
      source: e.source || "gentle-pi",
      sourceLabel: e.sourceLabel || (e.kind === "monitor" ? "monitor" : "bash"),
      kind: e.kind || prev.kind || "command",
      label: e.label || prev.label || e.id,
      status: mergedStatus,
      paused: Boolean(e.paused),
      pausedAt: e.pausedAt ?? null,
      stopping: Boolean(e.stopping),
      startedAt: e.startedAt ?? prev.startedAt ?? null,
      endedAt: e.endedAt ?? prev.endedAt ?? null,
      elapsedMs: prev.elapsedMs ?? (typeof e.startedAt === "number" ? Math.max(0, (e.endedAt ?? nowMs) - e.startedAt) : null),
      exitCode: e.exitCode ?? prev.exitCode ?? null,
      events: e.events ?? null,
      pid: e.pid ?? null,
      pgid: e.pgid ?? null,
      outputPath: e.outputPath || prev.outputPath || null,
      lastOutputLine: normalizePreviewLine(e.lastOutputLine ?? prev.lastOutputLine ?? null),
      networkWarning: Boolean(e.networkWarning),
      timeoutWarning: Boolean(e.timeoutWarning),
      capabilities: normalizeCapabilities(e.capabilities, {
        inspectOutput: true,
        pause: false,
        resume: false,
        cancel: isAct,
        rerun: true,
      }),
    });
  }

  return [...byId.values()];
}

/**
 * Built-in Adapter 2: Thiscloud native faster-whisper background transcription jobs.
 */
export function normalizeTranscribeJobs(transcribeJobs, nowMs = Date.now()) {
  if (!Array.isArray(transcribeJobs)) return [];
  const out = [];
  for (const raw of transcribeJobs) {
    if (!raw || typeof raw !== "object") continue;
    const id = typeof raw.jobId === "string" && raw.jobId.trim() ? raw.jobId.trim() : null;
    if (!id) continue;
    const rawStatus = String(raw.status || "starting").toLowerCase();
    const paused = Boolean(raw.paused);
    const isTerminal = rawStatus === "done" || rawStatus === "error" || rawStatus === "stopped";
    const status = !isTerminal && paused ? "paused" : rawStatus;
    const startedMs = typeof raw.startedAt === "string" ? Date.parse(raw.startedAt) : (typeof raw.startedAt === "number" ? raw.startedAt : NaN);
    const endedMs = typeof raw.finishedAt === "string" && raw.finishedAt ? Date.parse(raw.finishedAt) : NaN;
    const hasPid = Number.isInteger(raw.workerPid) || Number.isInteger(raw.pid);
    const percent = typeof raw.percent === "number" && Number.isFinite(raw.percent) ? Math.max(0, Math.min(100, Math.round(raw.percent))) : null;
    const etaSec = typeof raw.etaSec === "number" && Number.isFinite(raw.etaSec) ? Math.max(0, Math.round(raw.etaSec)) : null;

    out.push({
      id,
      source: "transcribe",
      sourceLabel: "whisper",
      kind: raw.mediaKind || "audio",
      label: raw.label || raw.fileName || id,
      status,
      paused: !isTerminal && paused,
      stopping: false,
      startedAt: Number.isFinite(startedMs) ? startedMs : null,
      endedAt: Number.isFinite(endedMs) ? endedMs : null,
      elapsedMs: Number.isFinite(startedMs) ? Math.max(0, (Number.isFinite(endedMs) ? endedMs : nowMs) - startedMs) : 0,
      exitCode: status === "done" ? 0 : null,
      percent,
      etaSec,
      device: raw.device || null,
      model: raw.model || null,
      previewText: raw.previewText || null,
      lastOutputLine: normalizePreviewLine(raw.lastOutputLine ?? raw.previewText ?? null),
      error: raw.error || null,
      outputPath: raw.outputPath || null,
      networkWarning: false,
      timeoutWarning: false,
      capabilities: {
        inspectOutput: true,
        pause: !isTerminal && !paused && hasPid,
        resume: !isTerminal && paused && hasPid,
        cancel: !isTerminal,
        rerun: true,
      },
    });
  }
  return out;
}

/**
 * Builds the unified `Jobs` card model from all registered adapters (`GentleJobsAdapter`,
 * `TranscribeJobsAdapter`, and optional `customAdapters`).
 */
export function buildJobsCardModel(
  snapshot,
  jobsState = null,
  transcribeJobs = [],
  { nowMs = Date.now(), pendingActionsById = null, customAdapters = [] } = {},
) {
  const rawItems = [
    ...normalizeGentleSnapshotJobs(snapshot, jobsState, nowMs),
    ...normalizeTranscribeJobs(transcribeJobs, nowMs),
  ];

  if (Array.isArray(customAdapters)) {
    for (const adapter of customAdapters) {
      if (typeof adapter !== "function") continue;
      try {
        const extra = adapter({ snapshot, jobsState, transcribeJobs, nowMs });
        if (Array.isArray(extra)) {
          for (const item of extra) {
            if (item && typeof item.id === "string" && item.id.trim()) rawItems.push(item);
          }
        }
      } catch {
        // Isolate failing custom adapters from breaking the Jobs card.
      }
    }
  }

  const jobs = rawItems.map((item) => {
    const disp = computeStatusDisplay(item, nowMs);
    const pendingAction = pendingActionsById?.get?.(`${item.source}:${item.id}`) || pendingActionsById?.get?.(item.id) || null;
    const metaParts = [];
    if (item.source === "transcribe" && typeof item.percent === "number" && disp.isActive) {
      metaParts.push(`${item.percent}%${item.etaSec ? ` · ETA ${formatJobElapsed(item.etaSec * 1000)}` : ""}`);
    } else if (typeof item.events === "number" && item.events > 0) {
      metaParts.push(`${item.events} ev`);
    }
    if (disp.statusText && !disp.isRunning) {
      metaParts.push(disp.statusText);
    }

    const warnings = [];
    if (item.networkWarning) warnings.push("red");
    if (item.timeoutWarning) warnings.push("timeout");

    return {
      ...item,
      status: disp.effectiveStatus,
      isRunning: disp.isRunning,
      isPaused: disp.isPaused,
      isActive: disp.isActive,
      isCompleted: disp.isCompleted,
      isFailed: disp.isFailed,
      isStopped: disp.isStopped,
      glyph: disp.glyph,
      statusText: disp.statusText,
      elapsedMs: disp.elapsedMs,
      elapsedText: disp.elapsedText,
      metaText: metaParts.join(" · "),
      warnings,
      lastOutputLine: normalizePreviewLine(item.lastOutputLine ?? item.previewText ?? null),
      pendingAction,
      capabilities: normalizeCapabilities(item.capabilities),
    };
  });

  // Sort: active (running first, then paused) ordered newest-first, then recent ordered newest-first.
  jobs.sort((a, b) => {
    const rank = (j) => (j.isRunning ? 0 : j.isPaused ? 1 : 2);
    const rDiff = rank(a) - rank(b);
    if (rDiff !== 0) return rDiff;
    const tA = a.endedAt ?? a.startedAt ?? 0;
    const tB = b.endedAt ?? b.startedAt ?? 0;
    if (tB !== tA) return tB - tA;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const runningCount = jobs.filter((j) => j.isRunning).length;
  const pausedCount = jobs.filter((j) => j.isPaused).length;
  const activeCount = runningCount + pausedCount;
  const recentCount = jobs.length - activeCount;

  let statusLabel = "idle";
  if (runningCount > 0 && pausedCount > 0) {
    statusLabel = `${runningCount} activos · ${pausedCount} pausados`;
  } else if (runningCount > 0) {
    statusLabel = `${runningCount} ${runningCount === 1 ? "activo" : "activos"}`;
  } else if (pausedCount > 0) {
    statusLabel = `${pausedCount} ${pausedCount === 1 ? "pausado" : "pausados"}`;
  } else if (recentCount > 0) {
    statusLabel = `${recentCount} ${recentCount === 1 ? "reciente" : "recientes"}`;
  }

  return {
    title: "Jobs",
    hasSession: Boolean(snapshot?.identity?.sessionId),
    statusLabel,
    isActive: activeCount > 0,
    runningCount,
    pausedCount,
    activeCount,
    recentCount,
    totalCount: jobs.length,
    jobs,
    hasAnyContent: jobs.length > 0,
    emptyText: "Sin jobs en segundo plano en esta sesión.",
  };
}

export function clampJobInspectorSize(width, height, maxW = 1400, maxH = 900) {
  const hiW = Math.max(JOB_INSPECTOR_SIZE_LIMITS.minWidth, maxW - JOB_INSPECTOR_SIZE_LIMITS.maxMargin);
  const hiH = Math.max(JOB_INSPECTOR_SIZE_LIMITS.minHeight, maxH - JOB_INSPECTOR_SIZE_LIMITS.maxMargin);
  return {
    width: Math.max(JOB_INSPECTOR_SIZE_LIMITS.minWidth, Math.min(hiW, Math.round(Number(width) || JOB_INSPECTOR_SIZE_LIMITS.defaultWidth))),
    height: Math.max(JOB_INSPECTOR_SIZE_LIMITS.minHeight, Math.min(hiH, Math.round(Number(height) || JOB_INSPECTOR_SIZE_LIMITS.defaultHeight))),
  };
}

export function computeResizedJobInspectorSize({ startW, startH, dx = 0, dy = 0, edge = "se", maxW = 1400, maxH = 900 }) {
  const nextW = edge === "e" || edge === "se" ? startW + dx : startW;
  const nextH = edge === "s" || edge === "se" ? startH + dy : startH;
  return clampJobInspectorSize(nextW, nextH, maxW, maxH);
}
