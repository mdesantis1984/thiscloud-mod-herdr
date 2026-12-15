/**
 * Pure models, parsers, GitHub `main` SHA comparison, and safe upgrade-script
 * builders for `Configuración → Actualizaciones (Gentle Shell y Engram)` and
 * the Activity Rail update badge in `Thiscloud Mod Herdr`.
 */

export const STACK_UPDATES_SHARED_KEY = "thiscloud.stackUpdates.status.v1";
export const STACK_UPDATES_STORAGE_KEY = "thiscloud.stackUpdates.cache.v1";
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

export function buildStackUpdatesViewModel(state = null, { checking = false, error = null } = {}) {
  const s = state && typeof state === "object" ? state : {};
  const shellVersion = s.gentleShellVersion || null;
  const piVersion = s.piVersion || null;
  const gentleAiVersion = s.gentleAiVersion || null;
  const engramVersion = s.engramVersion || null;
  const channel = s.channel || STACK_UPDATE_CHANNEL;

  const shellComp = compareCommitSha(s.shellCommit ?? extractMainShaFromVersion(shellVersion), s.latestShellSha);
  const gentleAiComp = compareCommitSha(s.gentleAiCommit ?? extractMainShaFromVersion(gentleAiVersion), s.latestGentleAiSha);
  const engramComp = compareCommitSha(s.engramCommit ?? extractMainShaFromVersion(engramVersion), s.latestEngramSha);

  const shellDesc = describeComponentStatus(shellComp, shellVersion);
  const gentleAiDesc = describeComponentStatus(gentleAiComp, gentleAiVersion);
  const engramDesc = describeComponentStatus(engramComp, engramVersion);

  const outdated = [];
  if (shellComp.hasUpdate) outdated.push({ id: "gentle-shell", label: "Gentle Shell", latestShort: shellComp.latestShort });
  if (gentleAiComp.hasUpdate) outdated.push({ id: "gentle-ai", label: "Gentle AI", latestShort: gentleAiComp.latestShort });
  if (engramComp.hasUpdate) outdated.push({ id: "engram", label: "Engram", latestShort: engramComp.latestShort });

  const updateCount = outdated.length;
  const hasUpdates = updateCount > 0;
  const hasShellOrAiUpdate = shellComp.hasUpdate || gentleAiComp.hasUpdate;

  const versionsParts = [];
  if (shellVersion) versionsParts.push(`gentle-shell ${shellVersion}`);
  if (piVersion) versionsParts.push(`pi ${piVersion}`);
  const versionsLine = versionsParts.length > 0 ? versionsParts.join(" · ") : "Sin leer todavía";

  const primaryCommand = "gentle-shell upgrade --channel main";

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
    { label: "Comando de actualización", value: primaryCommand, mono: true },
    { label: "Última revisión", value: formatUtcTimestamp(s.checkedAt), mono: true },
  ];

  let headline = "Todo el stack está al día en main";
  if (shellComp.hasUpdate && updateCount === 1) {
    headline = `Gentle Shell main tiene un commit más nuevo ${shellComp.latestShort}`;
  } else if (shellComp.hasUpdate && updateCount > 1) {
    headline = `Gentle Shell main (${shellComp.latestShort}) y ${updateCount - 1} componente${updateCount - 1 === 1 ? "" : "s"} más tienen actualizaciones`;
  } else if (updateCount === 1) {
    headline = `${outdated[0].label} main tiene un commit más nuevo ${outdated[0].latestShort}`;
  } else if (updateCount > 1) {
    headline = `${updateCount} componentes tienen commits más nuevos en main (${outdated.map((o) => o.label).join(", ")})`;
  }

  const description = "Corre gentle-shell upgrade --channel main (Gentle Shell + Gentle AI en main), actualiza Pi, extensiones en todos tus homes y compila Engram en main con backup verificado de SQLite. Las sesiones activas no se interrumpen.";

  const railBadge = {
    visible: hasUpdates,
    count: updateCount,
    tooltip: hasUpdates
      ? `Actualizaciones disponibles en main (${updateCount}): ${outdated.map((o) => `${o.label} ${o.latestShort}`).join(" · ")} — Clic para abrir Configuración → Actualizaciones`
      : "Stack al día en main",
  };

  return {
    rows,
    channel,
    checking: Boolean(checking),
    error: error ? String(error) : null,
    checkedAt: s.checkedAt ?? null,
    updateCount,
    hasUpdates,
    hasShellOrAiUpdate,
    hasEngramUpdate: engramComp.hasUpdate,
    outdated,
    headline,
    description,
    primaryCommand,
    railBadge,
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
    ? extraHomes.filter((h) => typeof h === "string" && h.trim().startsWith("/"))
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
