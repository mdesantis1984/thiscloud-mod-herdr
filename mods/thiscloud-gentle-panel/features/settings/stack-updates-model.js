/**
 * Pure models, parsers, GitHub `main` SHA comparison, and safe upgrade-script
 * builders for `Configuración → Actualizaciones (Gentle Shell y Engram)` and
 * the Activity Rail update badge in `Thiscloud Mod Herdr`.
 */

export const STACK_UPDATES_SHARED_KEY = "thiscloud.stackUpdates.status.v1";
export const STACK_UPDATES_STORAGE_KEY = "thiscloud.stackUpdates.cache.v1";
export const STACK_UPDATE_RUN_SHARED_KEY = "thiscloud.stackUpdates.run.v1";
export const DISMISSED_STACK_RUN_SHARED_KEY = "thiscloud.stackUpdates.dismissedRunId.v1";
export const STACK_UPDATE_RUN_SCHEMA = "thiscloud.stack-update-run/v1";
export const STACK_UPDATES_TTL_MS = 30 * 60 * 1000;
export const STACK_UPDATE_CHANNEL = "main";

export const STACK_UPDATE_REPOS = Object.freeze({
  gentleShell: "Gentleman-Programming/gentle-shell",
  gentleAi: "Gentleman-Programming/gentle-ai",
  engram: "Gentleman-Programming/engram",
});

const SHA_RE = /^[0-9a-f]{7,40}$/i;
const FULL_SHA_RE = /^[0-9a-f]{40}$/i;
const MAIN_SHA_IN_VERSION_RE = /-main\.([0-9a-f]{7,40})\b/i;

export function normalizeHexSha(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  return SHA_RE.test(trimmed) ? trimmed : null;
}

export function normalizeFullSha(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  return FULL_SHA_RE.test(trimmed) ? trimmed : null;
}

export function shortSha(sha, len = 12) {
  const norm = normalizeHexSha(sha);
  return norm ? norm.slice(0, len) : null;
}

export function extractMainShaFromVersion(versionStr) {
  if (typeof versionStr !== "string") return null;
  const m = MAIN_SHA_IN_VERSION_RE.exec(versionStr);
  return m ? m[1].toLowerCase() : null;
}

export function parseGentleShellVersionJson(stdout) {
  if (typeof stdout !== "string" || !stdout.trim()) return null;
  const lines = stdout.trim().split(/\r?\n/).reverse();
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object") {
        const gentleShell = typeof parsed.gentleShell === "string" ? parsed.gentleShell.trim() : null;
        const pi = typeof parsed.pi === "string" ? parsed.pi.trim() : null;
        const homeDir = typeof parsed.home?.dir === "string" ? parsed.home.dir.trim() : null;
        const homeMode = typeof parsed.home?.mode === "string" ? parsed.home.mode.trim() : null;
        if (gentleShell || pi) {
          return {
            gentleShell,
            pi,
            homeDir,
            homeMode,
            commit: extractMainShaFromVersion(gentleShell),
          };
        }
      }
    } catch {
      // Keep scanning lines.
    }
  }
  return null;
}

export function parseChannelStateJson(raw) {
  if (typeof raw !== "string" || !raw.trim()) {
    return { channel: STACK_UPDATE_CHANNEL, shellCommit: null, gentleAiCommit: null };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { channel: STACK_UPDATE_CHANNEL, shellCommit: null, gentleAiCommit: null };
    }
    const channel = parsed.channel === "release" ? "release" : "main";
    return {
      channel,
      shellCommit: normalizeHexSha(parsed.shellCommit),
      gentleAiCommit: normalizeHexSha(parsed.gentleAiCommit),
    };
  } catch {
    return { channel: STACK_UPDATE_CHANNEL, shellCommit: null, gentleAiCommit: null };
  }
}

export function parseCliVersionLine(stdout, expectedPrefix = "") {
  if (typeof stdout !== "string" || !stdout.trim()) return null;
  const firstLine = stdout.trim().split(/\r?\n/)[0].trim();
  if (!firstLine) return null;
  let version = firstLine;
  if (expectedPrefix) {
    const re = new RegExp(`^${expectedPrefix}\\s+v?`, "i");
    version = version.replace(re, "").trim();
  }
  version = version.replace(/^v(?=\d)/i, "").trim();
  if (!version) return null;
  return {
    raw: firstLine,
    version,
    commit: extractMainShaFromVersion(version),
  };
}

export function compareCommitSha(installedSha, latestSha) {
  const inst = normalizeHexSha(installedSha);
  const latest = normalizeHexSha(latestSha);
  if (!latest) {
    return {
      status: "unknown",
      hasUpdate: false,
      installedShort: shortSha(inst),
      latestShort: null,
    };
  }
  if (!inst) {
    return {
      status: "unknown",
      hasUpdate: false,
      installedShort: null,
      latestShort: shortSha(latest),
    };
  }
  const minLen = Math.min(inst.length, latest.length);
  const same = inst.slice(0, minLen) === latest.slice(0, minLen);
  return {
    status: same ? "up_to_date" : "update_available",
    hasUpdate: !same,
    installedShort: shortSha(inst),
    latestShort: shortSha(latest),
  };
}

export function formatUtcTimestamp(ts) {
  const ms = typeof ts === "number" ? ts : typeof ts === "string" ? Date.parse(ts) : Number.NaN;
  if (!Number.isFinite(ms) || ms <= 0) return "Sin revisar";
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

export function isStackUpdatesCacheFresh(cache, now = Date.now(), ttlMs = STACK_UPDATES_TTL_MS) {
  if (!cache || typeof cache !== "object") return false;
  const checkedAt = typeof cache.checkedAt === "number" ? cache.checkedAt : 0;
  if (!Number.isFinite(checkedAt) || checkedAt <= 0) return false;
  return now - checkedAt < ttlMs;
}

function describeComponentStatus(comp, fallbackVersion = null) {
  if (comp.status === "update_available" && comp.latestShort) {
    return {
      text: comp.installedShort
        ? `${comp.installedShort} → ${comp.latestShort} en main`
        : `commit más nuevo ${comp.latestShort} en main`,
      tone: "accent",
      badge: "Nuevo",
    };
  }
  if (comp.status === "up_to_date" && comp.installedShort) {
    return {
      text: `al día en main (${comp.installedShort})`,
      tone: "done",
      badge: "Al día",
    };
  }
  if (comp.latestShort && fallbackVersion) {
    return {
      text: `${fallbackVersion} · main en ${comp.latestShort}`,
      tone: "muted",
      badge: null,
    };
  }
  if (fallbackVersion) {
    return {
      text: fallbackVersion,
      tone: "muted",
      badge: null,
    };
  }
  return {
    text: "sin verificar",
    tone: "muted",
    badge: null,
  };
}

export function parseExtensionPackageUpdatesJson(stdout) {
  if (typeof stdout !== "string" || !stdout.trim()) return null;
  const lines = stdout.trim().split(/\r?\n/).reverse();
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.updates)) continue;
      const updates = parsed.updates
        .filter((u) => u && typeof u === "object" && typeof u.name === "string" && u.name.trim())
        .map((u) => ({
          name: u.name.trim(),
          source: typeof u.source === "string" && u.source.trim() ? u.source.trim() : u.name.trim(),
          type: u.type === "git" ? "git" : "npm",
          installed: typeof u.installed === "string" ? u.installed.trim() : "",
          latest: typeof u.latest === "string" ? u.latest.trim() : "",
          homes: Array.isArray(u.homes)
            ? u.homes.filter((h) => typeof h === "string" && h.trim()).map((h) => h.trim())
            : [],
        }));
      const checkedCount = typeof parsed.checkedCount === "number" && Number.isFinite(parsed.checkedCount)
        ? Math.max(0, Math.round(parsed.checkedCount))
        : 0;
      const homesChecked = Array.isArray(parsed.homesChecked)
        ? parsed.homesChecked.filter((h) => typeof h === "string" && h.trim())
        : [];
      return {
        checkedAt: typeof parsed.checkedAt === "number" && Number.isFinite(parsed.checkedAt) ? parsed.checkedAt : Date.now(),
        checkedCount,
        homesChecked,
        updates,
      };
    } catch {
      // Keep scanning lines.
    }
  }
  return null;
}

export function buildStackUpdatesViewModel(state = null, { checking = false, error = null, runState = null } = {}) {
  const s = state && typeof state === "object" ? state : {};
  const shellVersion = s.gentleShellVersion || null;
  const piVersion = s.piVersion || null;
  const gentleAiVersion = s.gentleAiVersion || null;
  const engramVersion = s.engramVersion || null;
  const channel = s.channel || STACK_UPDATE_CHANNEL;

  const shellComp = compareCommitSha(s.shellCommit ?? extractMainShaFromVersion(shellVersion), s.latestShellSha);
  const gentleAiComp = compareCommitSha(s.gentleAiCommit ?? extractMainShaFromVersion(gentleAiVersion), s.latestGentleAiSha);
  const engramComp = compareCommitSha(s.engramCommit ?? extractMainShaFromVersion(engramVersion), s.latestEngramSha);

  const gentleAiSource = typeof s.gentleAiSource === "string" ? s.gentleAiSource : null;
  const shellDesc = describeComponentStatus(shellComp, shellVersion);
  let gentleAiDesc = describeComponentStatus(gentleAiComp, gentleAiVersion);
  if (gentleAiComp.status === "unknown") {
    if (gentleAiSource === "bundled" && gentleAiVersion) {
      gentleAiDesc = {
        text: `${gentleAiVersion} (incluido en Gentle Shell)`,
        tone: "done",
        badge: "Incluido",
      };
    } else if (gentleAiSource === "missing" && shellVersion) {
      gentleAiDesc = {
        text: "incluido en Gentle Shell (opcional aparte)",
        tone: "muted",
        badge: "Incluido",
      };
    }
  }
  const engramDesc = describeComponentStatus(engramComp, engramVersion);

  const shellUnverified = !Boolean(shellVersion || shellComp.installedShort);
  const hasUnverifiedCore = shellUnverified;
  const unverifiedComponents = [];
  if (shellUnverified) unverifiedComponents.push("Gentle Shell");

  const extensionUpdates = Array.isArray(s.extensionUpdates)
    ? s.extensionUpdates
        .filter((u) => u && typeof u === "object" && typeof u.name === "string" && u.name.trim())
        .map((u) => ({
          name: u.name.trim(),
          source: typeof u.source === "string" ? u.source.trim() : u.name.trim(),
          type: u.type === "git" ? "git" : "npm",
          installed: typeof u.installed === "string" ? u.installed.trim() : "",
          latest: typeof u.latest === "string" ? u.latest.trim() : "",
          homes: Array.isArray(u.homes) ? u.homes.filter((h) => typeof h === "string" && h.trim()) : [],
        }))
    : [];
  const extensionCheckedCount =
    typeof s.extensionCheckedCount === "number" && Number.isFinite(s.extensionCheckedCount)
      ? Math.max(0, Math.round(s.extensionCheckedCount))
      : 0;
  const hasExtensionsUpdate = extensionUpdates.length > 0;
  const extensionsChecked = Array.isArray(s.extensionUpdates) && (extensionCheckedCount > 0 || hasExtensionsUpdate);

  const formatExtEntry = (u) => (u.installed && u.latest ? `${u.name} (${u.installed} → ${u.latest})` : u.name);
  let extensionsRowText = "sin verificar";
  let extensionsRowBadge = null;
  if (hasExtensionsUpdate) {
    const preview = extensionUpdates.slice(0, 2).map(formatExtEntry).join(", ");
    const extra = extensionUpdates.length > 2 ? ` y ${extensionUpdates.length - 2} más` : "";
    extensionsRowText = `${preview}${extra}`;
    extensionsRowBadge = {
      label: `${extensionUpdates.length} nueva${extensionUpdates.length === 1 ? "" : "s"}`,
      tone: "accent",
      mono: true,
    };
  } else if (extensionsChecked) {
    extensionsRowText = `al día (${extensionCheckedCount} paquete${extensionCheckedCount === 1 ? "" : "s"})`;
    extensionsRowBadge = { label: "Al día", tone: "done", mono: true };
  }

  const outdated = [];
  if (shellComp.hasUpdate) outdated.push({ id: "gentle-shell", label: "Gentle Shell", latestShort: shellComp.latestShort });
  if (gentleAiComp.hasUpdate) outdated.push({ id: "gentle-ai", label: "Gentle AI", latestShort: gentleAiComp.latestShort });
  if (engramComp.hasUpdate) outdated.push({ id: "engram", label: "Engram", latestShort: engramComp.latestShort });
  for (const ext of extensionUpdates) {
    outdated.push({
      id: `extension:${ext.name}`,
      label: ext.name,
      latestShort: ext.latest || "nueva",
      kind: "extension",
    });
  }

  const stackOutdatedCount =
    (shellComp.hasUpdate ? 1 : 0) + (gentleAiComp.hasUpdate ? 1 : 0) + (engramComp.hasUpdate ? 1 : 0);
  const updateCount = outdated.length;
  const hasUpdates = updateCount > 0;
  const hasShellOrAiUpdate = shellComp.hasUpdate || gentleAiComp.hasUpdate;
  const onlyExtensionsOutdated = hasExtensionsUpdate && stackOutdatedCount === 0;

  const versionsParts = [];
  if (shellVersion) versionsParts.push(`gentle-shell ${shellVersion}`);
  if (piVersion) versionsParts.push(`pi ${piVersion}`);
  const versionsLine = versionsParts.length > 0 ? versionsParts.join(" · ") : "Sin leer todavía";

  const primaryCommand = onlyExtensionsOutdated ? "pi update --extensions" : "gentle-shell upgrade --channel main";

  const rows = [
    { label: "Versiones", value: versionsLine, mono: true },
    { label: "Canal", value: channel, mono: true },
    {
      label: "Gentle Shell",
      value: shellDesc.text,
      mono: true,
      badge: shellDesc.badge ? { label: shellDesc.badge, tone: shellDesc.tone, mono: true } : null,
    },
    {
      label: "Gentle AI",
      value: gentleAiDesc.text,
      mono: true,
      badge: gentleAiDesc.badge ? { label: gentleAiDesc.badge, tone: gentleAiDesc.tone, mono: true } : null,
    },
    {
      label: "Engram",
      value: engramDesc.text,
      mono: true,
      badge: engramDesc.badge ? { label: engramDesc.badge, tone: engramDesc.tone, mono: true } : null,
    },
    {
      label: "Extensiones Pi",
      value: extensionsRowText,
      mono: true,
      badge: extensionsRowBadge,
    },
    { label: "Comando de actualización", value: primaryCommand, mono: true },
    { label: "Última revisión", value: formatUtcTimestamp(s.checkedAt), mono: true },
  ];

  let headline = hasUnverifiedCore
    ? "No se pudo verificar Gentle Shell localmente"
    : "Todo el stack está al día en main";
  if (onlyExtensionsOutdated) {
    if (extensionUpdates.length === 1) {
      const u = extensionUpdates[0];
      headline = `1 extensión de Pi tiene actualización (${formatExtEntry(u)})`;
    } else {
      const names = extensionUpdates.slice(0, 3).map((u) => u.name).join(", ");
      const extra = extensionUpdates.length > 3 ? ` y ${extensionUpdates.length - 3} más` : "";
      headline = `${extensionUpdates.length} extensiones de Pi tienen actualizaciones (${names}${extra})`;
    }
  } else if (shellComp.hasUpdate && updateCount === 1) {
    headline = `Gentle Shell main tiene un commit más nuevo ${shellComp.latestShort}`;
  } else if (shellComp.hasUpdate && updateCount > 1) {
    headline = `Gentle Shell main (${shellComp.latestShort}) y ${updateCount - 1} componente${updateCount - 1 === 1 ? "" : "s"} más tienen actualizaciones`;
  } else if (updateCount === 1) {
    headline = `${outdated[0].label} main tiene un commit más nuevo ${outdated[0].latestShort}`;
  } else if (updateCount > 1) {
    headline = `${updateCount} componentes tienen actualizaciones disponibles (${outdated.map((o) => o.label).join(", ")})`;
  }

  const description = onlyExtensionsOutdated
    ? "Ejecuta update --extensions en todos tus homes de Gentle Shell / Pi y limpia la caché jiti sin tocar Engram ni interrumpir sesiones activas."
    : "Corre gentle-shell upgrade --channel main (Gentle Shell + Gentle AI en main), actualiza Pi, extensiones en todos tus homes y compila Engram en main con backup verificado de SQLite. Las sesiones activas no se interrumpen.";

  const isRunning = runState?.status === "running";
  const railBadge = {
    visible: isRunning || hasUpdates,
    running: isRunning,
    percent: isRunning ? (typeof runState.percent === "number" ? runState.percent : 0) : null,
    count: updateCount,
    tooltip: isRunning
      ? `Actualizando (${runState.percent ?? 0}%): ${runState.currentStepLabel || "en curso"} — Clic para ver progreso`
      : hasUpdates
        ? `Actualizaciones disponibles (${updateCount}): ${outdated.map((o) => `${o.label} ${o.latestShort}`).join(" · ")} — Clic para abrir Configuración → Actualizaciones`
        : hasUnverifiedCore
          ? "No se pudo verificar Gentle Shell localmente"
          : "Stack y extensiones al día",
  };

  const hasRemoteData = Boolean(s.latestShellSha || s.latestGentleAiSha || s.latestEngramSha);

  return {
    rows,
    channel,
    checking: Boolean(checking),
    error: error ? String(error) : null,
    checkedAt: s.checkedAt ?? null,
    hasRemoteData,
    shellUnverified,
    hasUnverifiedCore,
    unverifiedComponents,
    updateCount,
    hasUpdates,
    hasShellOrAiUpdate,
    hasEngramUpdate: engramComp.hasUpdate,
    hasExtensionsUpdate,
    extensionUpdates,
    extensionCheckedCount,
    outdated,
    headline,
    description,
    primaryCommand,
    railBadge,
    isRunning,
  };
}

export function formatElapsedDuration(ms) {
  const num = Number(ms);
  if (!Number.isFinite(num) || num < 0) return "";
  if (num < 1000) return "<1s";
  const totalSec = Math.round(num / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return sec > 0 ? `${min}m ${sec}s` : `${min}m`;
}

/**
 * Parses GitHub `/compare/<from>...<to>` or `/commits?sha=main` JSON response
 * into a clean bounded release-notes structure.
 */
export function parseGitHubCompareNotes(rawJson, repo, fromSha = null, toSha = null) {
  if (typeof rawJson !== "string" || !rawJson.trim()) return null;
  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }
  const rawCommits = Array.isArray(parsed?.commits)
    ? parsed.commits
    : Array.isArray(parsed)
      ? parsed
      : [];
  if (rawCommits.length === 0) return null;

  const isCompare = Array.isArray(parsed?.commits);
  const ordered = isCompare ? [...rawCommits].reverse() : rawCommits;
  const commits = ordered
    .slice(0, 10)
    .map((c) => {
      const sha = typeof c?.sha === "string" ? c.sha.trim().slice(0, 7) : "";
      const fullMsg = typeof c?.commit?.message === "string" ? c.commit.message : "";
      const subject = fullMsg.split(/\r?\n/, 1)[0]?.trim().slice(0, 140) ?? "";
      const dateRaw = typeof c?.commit?.author?.date === "string" ? c.commit.author.date : null;
      return { sha, subject, date: dateRaw ? dateRaw.slice(0, 10) : null };
    })
    .filter((c) => c.sha && c.subject);

  if (commits.length === 0) return null;
  return {
    repo: typeof repo === "string" ? repo : "",
    fromSha: shortSha(fromSha),
    toSha: shortSha(toSha) ?? commits[0].sha,
    aheadBy: typeof parsed?.ahead_by === "number" ? parsed.ahead_by : commits.length,
    isDiff: Boolean(isCompare && fromSha),
    commits,
  };
}

/**
 * Parses the atomic live JSON state file (`current-run.json`) written by
 * `herdr-stack-updater.mjs`.
 */
export function parseStackUpdateRunState(rawJson) {
  if (typeof rawJson !== "string" || !rawJson.trim()) return null;
  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || parsed.schema !== STACK_UPDATE_RUN_SCHEMA) {
    return null;
  }
  const validStatus = ["running", "completed", "completed_with_errors", "failed"].includes(parsed.status)
    ? parsed.status
    : "running";
  const steps = Array.isArray(parsed.steps)
    ? parsed.steps
        .filter((s) => s && typeof s === "object" && typeof s.id === "string")
        .map((s) => ({
          id: s.id,
          label: typeof s.label === "string" ? s.label : s.id,
          component: typeof s.component === "string" ? s.component : "stack",
          status: ["pending", "running", "ok", "failed", "skipped"].includes(s.status) ? s.status : "pending",
          startedAt: typeof s.startedAt === "string" ? s.startedAt : null,
          endedAt: typeof s.endedAt === "string" ? s.endedAt : null,
          durationMs: typeof s.durationMs === "number" && Number.isFinite(s.durationMs) ? s.durationMs : null,
          exitCode: typeof s.exitCode === "number" && Number.isInteger(s.exitCode) ? s.exitCode : null,
          summary: typeof s.summary === "string" && s.summary.trim() ? s.summary.trim() : null,
          errorSnippet: typeof s.errorSnippet === "string" && s.errorSnippet.trim() ? s.errorSnippet.trim() : null,
        }))
    : [];
  const failedSteps = Array.isArray(parsed.failedSteps)
    ? parsed.failedSteps.filter((s) => s && typeof s === "object" && typeof s.label === "string")
    : steps.filter((s) => s.status === "failed");
  const recentLogLines = Array.isArray(parsed.recentLogLines)
    ? parsed.recentLogLines.filter((l) => typeof l === "string" && l.trim()).slice(-200)
    : [];
  const packagesUpdated = Array.isArray(parsed.packagesUpdated)
    ? parsed.packagesUpdated.filter((p) => p && typeof p === "object" && typeof p.name === "string")
    : [];

  return {
    schema: parsed.schema,
    runId: typeof parsed.runId === "string" ? parsed.runId : null,
    pid: typeof parsed.pid === "number" && Number.isInteger(parsed.pid) ? parsed.pid : null,
    scope:
      parsed.scope === "gentle-shell" || parsed.scope === "engram" || parsed.scope === "thiscloud-mod" || parsed.scope === "extensions"
        ? parsed.scope
        : "all",
    status: validStatus,
    startedAt: typeof parsed.startedAt === "string" ? parsed.startedAt : null,
    updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
    finishedAt: typeof parsed.finishedAt === "string" ? parsed.finishedAt : null,
    dismissedAt: typeof parsed.dismissedAt === "string" && parsed.dismissedAt.trim() ? parsed.dismissedAt.trim() : null,
    percent: typeof parsed.percent === "number" && Number.isFinite(parsed.percent)
      ? Math.max(0, Math.min(100, Math.round(parsed.percent)))
      : 0,
    currentStepId: typeof parsed.currentStepId === "string" ? parsed.currentStepId : null,
    currentStepLabel: typeof parsed.currentStepLabel === "string" ? parsed.currentStepLabel : null,
    logPath: typeof parsed.logPath === "string" ? parsed.logPath : null,
    beforeVersions: parsed.beforeVersions && typeof parsed.beforeVersions === "object" ? parsed.beforeVersions : null,
    afterVersions: parsed.afterVersions && typeof parsed.afterVersions === "object" ? parsed.afterVersions : null,
    packagesUpdated,
    sessionsReloaded:
      parsed.sessionsReloaded && typeof parsed.sessionsReloaded === "object"
        ? parsed.sessionsReloaded
        : null,
    releaseNotes: parsed.releaseNotes && typeof parsed.releaseNotes === "object" ? parsed.releaseNotes : {},
    steps,
    recentLogLines,
    failedSteps,
  };
}

/**
 * Pure view-model for the live progress card, error diagnostics, retry controls,
 * and before/after summary in `Configuración → Actualizaciones`.
 */
export function buildStackUpdateRunViewModel(runState, { now = Date.now() } = {}) {
  if (!runState || typeof runState !== "object") return null;
  const isRunning = runState.status === "running";
  const isCompleted = runState.status === "completed";
  const isPartial = runState.status === "completed_with_errors";
  const isFailed = runState.status === "failed";
  const hasErrors = isPartial || isFailed || (runState.failedSteps?.length ?? 0) > 0;

  const startMs = runState.startedAt ? Date.parse(runState.startedAt) : Number.NaN;
  const endMs = runState.finishedAt ? Date.parse(runState.finishedAt) : now;
  const elapsedMs = Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, endMs - startMs) : null;

  const totalSteps = runState.steps.length;
  const completedSteps = runState.steps.filter((s) => s.status === "ok" || s.status === "failed" || s.status === "skipped").length;
  const okSteps = runState.steps.filter((s) => s.status === "ok").length;
  const failedCount = runState.failedSteps.length;

  const isModScope = runState.scope === "thiscloud-mod";
  const isExtensionsScope = runState.scope === "extensions";
  let title = isModScope
    ? "Actualizando Thiscloud Mod"
    : isExtensionsScope
      ? "Actualizando extensiones de Pi"
      : "Actualización en curso";
  let tone = "accent";
  let subtitle = runState.currentStepLabel
    ? `Etapa ${Math.min(completedSteps + 1, Math.max(1, totalSteps))}/${totalSteps} · ${runState.currentStepLabel}`
    : isModScope
      ? "Ejecutando etapas de actualización de Thiscloud Mod…"
      : isExtensionsScope
        ? "Ejecutando update --extensions en tus homes…"
        : "Ejecutando etapas de actualización…";

  if (isCompleted) {
    title = isModScope
      ? "Thiscloud Mod actualizado"
      : isExtensionsScope
        ? "Extensiones de Pi actualizadas"
        : "Actualización completada";
    tone = "done";
    subtitle = isModScope
      ? `${okSteps} etapa${okSteps === 1 ? "" : "s"} OK · mod verificado y refrescado automáticamente`
      : isExtensionsScope
        ? `${okSteps} etapa${okSteps === 1 ? "" : "s"} OK · paquetes actualizados y caché jiti limpia`
        : `${okSteps} etapa${okSteps === 1 ? "" : "s"} OK · versiones y panel refrescados automáticamente`;
  } else if (isPartial) {
    title = isModScope
      ? `Thiscloud Mod actualizado con ${failedCount} error${failedCount === 1 ? "" : "es"}`
      : isExtensionsScope
        ? `Extensiones de Pi actualizadas con ${failedCount} error${failedCount === 1 ? "" : "es"}`
        : `Actualización completada con ${failedCount} error${failedCount === 1 ? "" : "es"}`;
    tone = "warning";
    subtitle = `${okSteps} etapa${okSteps === 1 ? "" : "s"} OK · ${failedCount} con error — revisá el detalle abajo o reintentá`;
  } else if (isFailed) {
    title = isModScope
      ? "Falló la actualización de Thiscloud Mod"
      : isExtensionsScope
        ? "Falló la actualización de extensiones de Pi"
        : "La actualización falló";
    tone = "danger";
    subtitle = `${failedCount} etapa${failedCount === 1 ? "" : "s"} fallida${failedCount === 1 ? "" : "s"} — podés reintentar o abrir el log completo`;
  }

  const versionDiffs = [];
  if (runState.beforeVersions && runState.afterVersions) {
    const pushDiff = (label, before, after) => {
      if (!before && !after) return;
      const changed = Boolean(before && after && before !== after);
      versionDiffs.push({
        label,
        before: before || "—",
        after: after || "—",
        changed,
      });
    };
    pushDiff("Thiscloud Mod", runState.beforeVersions.thiscloudMod, runState.afterVersions.thiscloudMod);
    pushDiff("Gentle Shell", runState.beforeVersions.gentleShell, runState.afterVersions.gentleShell);
    pushDiff("Pi", runState.beforeVersions.pi, runState.afterVersions.pi);
    pushDiff("Gentle AI", runState.beforeVersions.gentleAi, runState.afterVersions.gentleAi);
    pushDiff("Engram", runState.beforeVersions.engram, runState.afterVersions.engram);
  }

  return {
    runId: runState.runId,
    scope: runState.scope,
    status: runState.status,
    dismissedAt: runState.dismissedAt ?? null,
    isRunning,
    isFinished: !isRunning,
    hasErrors,
    tone,
    title,
    subtitle,
    percent: isRunning ? runState.percent : 100,
    elapsedLabel: elapsedMs !== null ? formatElapsedDuration(elapsedMs) : "",
    totalSteps,
    completedSteps,
    okSteps,
    failedCount,
    steps: runState.steps.map((s) => ({
      ...s,
      durationLabel: s.durationMs !== null ? formatElapsedDuration(s.durationMs) : "",
    })),
    failedSteps: runState.failedSteps,
    recentLogLines: runState.recentLogLines,
    logPath: runState.logPath,
    versionDiffs,
    packagesUpdated: runState.packagesUpdated,
  };
}

/**
 * Determines whether a stack/mod update summary card should be displayed.
 * Running updates are always shown; finished runs stay hidden once dismissed
 * either via `current-run.json` (`dismissedAt`) or the global shared/stored run ID.
 */
export function isStackUpdateRunVisible(runVm, dismissedRunId = null) {
  if (!runVm || typeof runVm !== "object") return false;
  if (runVm.isRunning) return true;
  if (runVm.dismissedAt) return false;
  if (dismissedRunId && runVm.runId && dismissedRunId === runVm.runId) return false;
  return true;
}

/**
 * Stamps `dismissedAt` losslessly onto a finished `current-run.json` payload so the
 * completed update banner never reappears in any present or future session.
 * Returns `null` if the payload is invalid or still running.
 */
export function markStackUpdateRunDismissedJson(rawJson, dismissedAtIso = new Date().toISOString()) {
  if (typeof rawJson !== "string" || !rawJson.trim()) return null;
  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || parsed.schema !== STACK_UPDATE_RUN_SCHEMA) return null;
  if (parsed.status === "running") return null;
  const stamp = typeof dismissedAtIso === "string" && dismissedAtIso.trim()
    ? dismissedAtIso.trim()
    : new Date().toISOString();
  return `${JSON.stringify({ ...parsed, dismissedAt: stamp }, null, 2)}\n`;
}

const PRODUCT_SCOPE_MATCH = Object.freeze({
  "thiscloud-mod": new Set(["thiscloud-mod"]),
  "gentle-shell": new Set(["all", "gentle-shell", "extensions"]),
  "gentle-ai": new Set(["all", "gentle-shell"]),
  pi: new Set(["all", "gentle-shell", "extensions"]),
  engram: new Set(["all", "engram"]),
});

/**
 * Resolves the newest installation log file for a product tab inside
 * `Novedades y changelog`, even after the update summary banner has been dismissed.
 */
export function resolveLatestUpdateLogForProduct(
  productId,
  { currentRun = null, logFiles = [], logsDir = "" } = {},
) {
  const allowedScopes = PRODUCT_SCOPE_MATCH[productId];
  if (!allowedScopes) return null;

  const cleanDir = typeof logsDir === "string" ? logsDir.replace(/\/+$/, "") : "";
  const sortedLogs = Array.isArray(logFiles)
    ? [...logFiles]
        .filter((name) => typeof name === "string" && name.endsWith(".log") && !name.includes("/") && !name.includes(".."))
        .sort((a, b) => (b > a ? 1 : b < a ? -1 : 0))
    : [];

  if (
    currentRun &&
    typeof currentRun.logPath === "string" &&
    currentRun.logPath.trim() &&
    allowedScopes.has(currentRun.scope || "all")
  ) {
    const p = currentRun.logPath.trim();
    const slash = p.lastIndexOf("/");
    return {
      path: p,
      fileName: slash >= 0 ? p.slice(slash + 1) : p,
      scopeMatched: true,
    };
  }

  if (!cleanDir || sortedLogs.length === 0) return null;
  const isMod = productId === "thiscloud-mod";
  const matched = sortedLogs.find((name) => (isMod ? name.includes("thiscloud-mod") : !name.includes("thiscloud-mod")));
  const chosen = matched || sortedLogs[0];
  if (!chosen) return null;
  return {
    path: `${cleanDir}/${chosen}`,
    fileName: chosen,
    scopeMatched: Boolean(matched),
  };
}

/**
 * Builds per-component release notes cards combining pending GitHub updates
 * (before updating) and post-update installed changelogs (after updating).
 */
export function buildReleaseNotesViewModel(stackUpdatesState = null, runState = null) {
  const pendingNotes = stackUpdatesState?.releaseNotes && typeof stackUpdatesState.releaseNotes === "object"
    ? stackUpdatesState.releaseNotes
    : {};
  const runNotes = runState?.releaseNotes && typeof runState.releaseNotes === "object"
    ? runState.releaseNotes
    : {};

  const components = [
    { key: "gentleShell", label: "Gentle Shell", repo: STACK_UPDATE_REPOS.gentleShell },
    { key: "gentleAi", label: "Gentle AI", repo: STACK_UPDATE_REPOS.gentleAi },
    { key: "engram", label: "Engram", repo: STACK_UPDATE_REPOS.engram },
  ];

  const sections = [];
  for (const comp of components) {
    const pending = pendingNotes[comp.key] ?? null;
    const installed = runNotes[comp.key] ?? null;
    // Prefer pending diff if an update is currently available; otherwise show last installed diff or recent commits
    const chosen = (pending && pending.isDiff && pending.commits?.length > 0)
      ? { ...pending, mode: "pending" }
      : (installed && installed.isDiff && installed.commits?.length > 0)
        ? { ...installed, mode: "installed" }
        : (pending && pending.commits?.length > 0)
          ? { ...pending, mode: "recent" }
          : (installed && installed.commits?.length > 0)
            ? { ...installed, mode: "recent" }
            : null;
    if (!chosen) continue;

    const rangeLabel = chosen.fromSha && chosen.toSha && chosen.fromSha !== chosen.toSha
      ? `${chosen.fromSha} → ${chosen.toSha}`
      : (chosen.toSha ? `main @ ${chosen.toSha}` : "main");
    const badgeLabel = chosen.mode === "pending"
      ? `${chosen.aheadBy || chosen.commits.length} nuevo${(chosen.aheadBy || chosen.commits.length) === 1 ? "" : "s"}`
      : chosen.mode === "installed"
        ? "Instalado"
        : "Últimos cambios";
    const badgeTone = chosen.mode === "pending" ? "accent" : chosen.mode === "installed" ? "done" : "muted";

    sections.push({
      key: comp.key,
      label: comp.label,
      repo: chosen.repo || comp.repo,
      mode: chosen.mode,
      rangeLabel,
      badgeLabel,
      badgeTone,
      commits: chosen.commits.slice(0, 8),
      totalCount: chosen.aheadBy || chosen.commits.length,
    });
  }

  return {
    hasNotes: sections.length > 0,
    sections,
    packagesUpdated: Array.isArray(runState?.packagesUpdated) ? runState.packagesUpdated : [],
  };
}

function shellSingleQuote(str) {
  return `'${String(str).replace(/'/g, "'\\''")}'`;
}

/**
 * Builds a deterministic, generic bash script that updates the Gentleman stack
 * to the latest `main` commits with safe Engram SQLite backup + integrity check,
 * official `gentle-shell upgrade --channel main`, multi-home setup/extensions,
 * `gentle-ai sync`, and Pi jiti cache cleanup.
 */
export function buildStackUpgradeScript({ scope = "all", extraHomes = [] } = {}) {
  const mode = scope === "gentle-shell" || scope === "engram" ? scope : "all";
  const includeEngram = mode === "all" || mode === "engram";
  const includeShell = mode === "all" || mode === "gentle-shell";
  const safeHomes = Array.isArray(extraHomes)
    ? extraHomes.filter((h) => {
        if (typeof h !== "string") return false;
        const t = h.trim();
        return t.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(t) || /^\\\\[^\\]+\\[^\\]+/.test(t);
      })
    : [];

  const lines = [
    "set -uo pipefail",
    'LOG_DIR="$HOME/.gentle-shell/update-logs"',
    'mkdir -p "$LOG_DIR"',
    'LOG="$LOG_DIR/stack-update-$(date +%Y%m%d-%H%M%S).log"',
    'exec > >(tee -a "$LOG") 2>&1',
    'step() { printf "\\n===== %s =====\\n" "$*"; }',
    'run() { step "$*"; "$@"; local rc=$?; echo "-> exit $rc"; return $rc; }',
    'echo "Log: $LOG"',
  ];

  if (includeEngram) {
    lines.push(
      'step "Engram (main): backup + compilación + verificación"',
      'ENGRAM_BIN="$(command -v engram || true)"',
      'if [ -n "$ENGRAM_BIN" ]; then',
      '  ENGRAM_REAL="$(readlink -f "$ENGRAM_BIN")"',
      '  BK="$HOME/.engram-backups/$(date +%Y%m%d-%H%M%S)"',
      '  mkdir -p "$BK"',
      '  if [ -f "$HOME/.engram/engram.db" ] && command -v sqlite3 >/dev/null 2>&1; then',
      '    sqlite3 "$HOME/.engram/engram.db" ".backup \'$BK/engram.db\'" || { echo "FATAL: fallo backup SQLite de Engram"; exit 1; }',
      '    CHK="$(sqlite3 "$BK/engram.db" "PRAGMA integrity_check;" | head -n 1)"',
      '    [ "$CHK" = "ok" ] || { echo "FATAL: integridad SQLite inválida ($CHK)"; exit 1; }',
      '    echo "Backup SQLite OK: $BK/engram.db"',
      '  fi',
      '  cp -a "$ENGRAM_REAL" "$BK/engram-prev" || true',
      '  SRC="${TMPDIR:-/tmp}/engram-main-src"',
      '  if [ -d "$SRC/.git" ]; then',
      '    git -C "$SRC" fetch --depth=1 origin main && git -C "$SRC" checkout -q main && git -C "$SRC" reset --hard origin/main',
      '  else',
      '    rm -rf "$SRC" && git clone --depth=1 --branch main https://github.com/Gentleman-Programming/engram "$SRC"',
      '  fi',
      '  SHA="$(git -C "$SRC" rev-parse --short=7 HEAD)"',
      '  BASE_VER="$(git -C "$SRC" describe --tags --abbrev=0 2>/dev/null | sed "s/^v//" || echo "3.7.3")"',
      '  VER="${BASE_VER}-main.${SHA}"',
      '  (cd "$SRC" && GOTOOLCHAIN=auto go build -trimpath -ldflags "-s -w -X main.version=$VER" -o "${TMPDIR:-/tmp}/engram-main" ./cmd/engram)',
      '  "${TMPDIR:-/tmp}/engram-main" --version',
      '  install -m 0755 "${TMPDIR:-/tmp}/engram-main" "${ENGRAM_REAL}.new" && mv -f "${ENGRAM_REAL}.new" "$ENGRAM_REAL"',
      '  if command -v systemctl >/dev/null 2>&1 && systemctl --user list-unit-files engram-serve.service >/dev/null 2>&1; then',
      '    systemctl --user restart engram-serve.service || true',
      '    for _i in $(seq 1 20); do curl -sf -m2 http://127.0.0.1:7437/health >/dev/null && break; sleep 1; done',
      '  fi',
      '  engram --version',
      'else',
      '  echo "engram no encontrado en PATH; omitiendo compilación de Engram."',
      'fi',
    );
  }

  if (includeShell) {
    lines.push(
      'run gentle-shell upgrade --channel main || exit $?',
      'run gentle-shell update || true',
      'run gentle-shell --isolated setup || true',
      'run gentle-shell --isolated update --extensions || true',
    );
    for (const h of safeHomes) {
      const q = shellSingleQuote(h);
      lines.push(
        `if [ -d ${q} ]; then`,
        `  run gentle-shell --home ${q} setup || true`,
        `  run gentle-shell --home ${q} update --extensions || true`,
        "fi",
      );
    }
    lines.push(
      'if command -v gentle-ai >/dev/null 2>&1; then run gentle-ai sync || true; fi',
      'rm -rf "$HOME/.cache/pi-tmp/jiti" 2>/dev/null || true',
    );
  }

  lines.push(
    'step "Versiones finales"',
    'gentle-shell --version 2>/dev/null || true',
    'gentle-ai --version 2>/dev/null || true',
    'engram --version 2>/dev/null || true',
    'echo ""',
    'echo "ACTUALIZACIÓN COMPLETADA. Podés volver a Configuración → Actualizaciones y presionar Buscar actualizaciones."',
  );

  return lines.join("\n");
}
