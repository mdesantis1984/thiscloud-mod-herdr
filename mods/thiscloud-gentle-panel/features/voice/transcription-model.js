export const TRANSCRIBE_JOB_SCHEMA = "thiscloud.transcribe-job/v1";

export const COMPLETED_JOB_DISPLAY_MS = 35_000;
export const STALE_RUNNING_JOB_MS = 10 * 60_000;

export function formatDurationClock(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n < 0) return "0:00";
  const rounded = Math.round(n);
  const hrs = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function formatEtaRemaining(etaSec, status) {
  if (status === "done") return "Completado";
  if (status === "error") return "Error";
  if (status === "starting" || status === "loading_model") {
    const est = Number(etaSec);
    if (Number.isFinite(est) && est > 0) {
      return `Cargando modelo · ~${formatCompactEta(est)} restantes`;
    }
    return "Cargando modelo…";
  }
  const n = Number(etaSec);
  if (!Number.isFinite(n) || n < 0) return "Calculando tiempo…";
  if (n < 1) return "Finalizando…";
  return `~${formatCompactEta(n)} restantes`;
}

export function formatCompactEta(seconds) {
  const s = Math.max(1, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
}

export function parseTranscribeJobState(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) return null;
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  if (parsed.schema !== TRANSCRIBE_JOB_SCHEMA) return null;
  if (typeof parsed.jobId !== "string" || !parsed.jobId.trim()) return null;

  const status = typeof parsed.status === "string" ? parsed.status : "starting";
  const totalSec = Number.isFinite(Number(parsed.totalSec)) ? Math.max(0, Number(parsed.totalSec)) : 0;
  const processedSec = Number.isFinite(Number(parsed.processedSec)) ? Math.max(0, Number(parsed.processedSec)) : 0;
  const rawPercent = Number(parsed.percent);
  const computedPercent = Number.isFinite(rawPercent)
    ? rawPercent
    : status === "done"
      ? 100
      : totalSec > 0
        ? (processedSec / totalSec) * 100
        : 0;
  const percent = Math.max(0, Math.min(100, Math.round(computedPercent)));

  return {
    jobId: parsed.jobId.trim(),
    sessionId: typeof parsed.sessionId === "string" ? parsed.sessionId : "",
    label: typeof parsed.label === "string" && parsed.label.trim() ? parsed.label.trim() : "Media",
    fileName: typeof parsed.fileName === "string" && parsed.fileName.trim() ? parsed.fileName.trim() : "archivo",
    mediaKind: parsed.mediaKind === "video" ? "video" : "audio",
    sourcePath: typeof parsed.sourcePath === "string" ? parsed.sourcePath : "",
    outputPath: typeof parsed.outputPath === "string" ? parsed.outputPath : "",
    status,
    paused: Boolean(parsed.paused),
    pausedAt: typeof parsed.pausedAt === "string" && parsed.pausedAt ? parsed.pausedAt : null,
    pid: Number.isInteger(parsed.pid) ? parsed.pid : null,
    pgid: Number.isInteger(parsed.pgid) ? parsed.pgid : null,
    workerPid: Number.isInteger(parsed.workerPid) ? parsed.workerPid : null,
    workerPgid: Number.isInteger(parsed.workerPgid) ? parsed.workerPgid : null,
    unitName: typeof parsed.unitName === "string" ? parsed.unitName : "",
    language: typeof parsed.language === "string" ? parsed.language : "es",
    device: typeof parsed.device === "string" ? parsed.device : "",
    model: typeof parsed.model === "string" ? parsed.model : "large-v3",
    totalSec,
    processedSec,
    percent,
    etaSec: Number.isFinite(Number(parsed.etaSec)) ? Math.max(0, Number(parsed.etaSec)) : null,
    speedFactor: Number.isFinite(Number(parsed.speedFactor)) ? Number(parsed.speedFactor) : null,
    startedAt: typeof parsed.startedAt === "string" ? parsed.startedAt : "",
    updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    finishedAt: typeof parsed.finishedAt === "string" ? parsed.finishedAt : "",
    previewText: typeof parsed.previewText === "string" ? parsed.previewText : "",
    error: typeof parsed.error === "string" && parsed.error.trim() ? parsed.error.trim() : null,
  };
}

/**
 * Filters and formats active + recently completed transcription jobs for the Herdr composer banner.
 */
export function buildTranscriptionBannerModel(jobs, { nowMs = Date.now(), dismissedIds = new Set() } = {}) {
  const list = Array.isArray(jobs) ? jobs : [];
  const visible = [];

  for (const job of list) {
    if (!job || !job.jobId || dismissedIds.has(job.jobId)) continue;
    const isActive = job.status === "starting" || job.status === "loading_model" || job.status === "transcribing";
    const updatedMs = job.updatedAt ? Date.parse(job.updatedAt) : NaN;
    const finishedMs = job.finishedAt ? Date.parse(job.finishedAt) : updatedMs;

    if (isActive) {
      if (Number.isFinite(updatedMs) && nowMs - updatedMs > STALE_RUNNING_JOB_MS) {
        continue;
      }
    } else if (job.status === "done" || job.status === "error") {
      if (Number.isFinite(finishedMs) && nowMs - finishedMs > COMPLETED_JOB_DISPLAY_MS) {
        continue;
      }
    } else {
      continue;
    }

    const deviceBadge = job.device === "cuda" ? "GPU" : job.device === "cpu" ? "CPU" : "";
    const timeRangeText = job.totalSec > 0
      ? `${formatDurationClock(job.processedSec)} / ${formatDurationClock(job.totalSec)}`
      : "";

    visible.push({
      ...job,
      isActive,
      isDone: job.status === "done",
      isError: job.status === "error",
      deviceBadge,
      timeRangeText,
      etaText: formatEtaRemaining(job.etaSec, job.status),
      percentText: `${job.percent}%`,
    });
  }

  visible.sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    const ta = Date.parse(a.updatedAt || a.startedAt || "") || 0;
    const tb = Date.parse(b.updatedAt || b.startedAt || "") || 0;
    return tb - ta;
  });

  return {
    jobs: visible,
    activeCount: visible.filter((j) => j.isActive).length,
    hasVisible: visible.length > 0,
  };
}
