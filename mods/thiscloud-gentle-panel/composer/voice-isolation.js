export const DEFAULT_VOICE_SLICE = "pi-voice.slice";
export const VOICE_EXEC_TIMEOUT_MS = 930_000; // 15 min dictation + 30 s finalize grace
export const VOICE_STATE_POLL_INTERVAL_MS = 85; // ~12 Hz serialized polling to prevent QuickJS GC/OOM churn

export function sanitizeVoiceUnitId(takeId) {
  const raw = typeof takeId === "string" ? takeId.toLowerCase() : "";
  const cleaned = raw.replace(/[^a-z0-9_-]/g, "").slice(0, 40);
  const suffix = cleaned || `${Date.now().toString(36)}`;
  return `thiscloud-voice-${suffix}`;
}

/**
 * Builds a shell launcher that runs `herdr-voice-bridge.mjs` (and any `voice_server.py`
 * daemon it spawns) inside an isolated systemd user transient scope under `pi-voice.slice`
 * instead of `herdr-app`'s cgroup scope, so voice/Whisper/Parakeet RAM is never attributed
 * to Herdr's memory accounting. Falls back cleanly to direct `node` on non-systemd hosts.
 */
export function buildIsolatedVoiceLaunch(
  bridgeScript,
  bridgeArgs = [],
  { takeId = "", slice = DEFAULT_VOICE_SLICE } = {},
) {
  const unitName = sanitizeVoiceUnitId(takeId);
  const safeSlice = typeof slice === "string" && /^[a-z0-9._-]+\.slice$/i.test(slice.trim())
    ? slice.trim()
    : DEFAULT_VOICE_SLICE;
  const safeBridgeArgs = Array.isArray(bridgeArgs) ? bridgeArgs.map((a) => String(a)) : [];

  const wrapper = [
    'unit="$1"; slice="$2"; bridge="$3"; shift 3',
    'if command -v systemd-run >/dev/null 2>&1 && [ -n "${XDG_RUNTIME_DIR:-}" ] && [ -S "$XDG_RUNTIME_DIR/systemd/private" ]; then',
    '  exec systemd-run --user --scope --quiet --collect --slice="$slice" --unit="$unit" --description="Thiscloud Voice To Text (isolated from Herdr)" -- node "$bridge" "$@"',
    'fi',
    'exec node "$bridge" "$@"',
  ].join("\n");

  return {
    command: "sh",
    args: ["-c", wrapper, "_", unitName, safeSlice, String(bridgeScript), ...safeBridgeArgs],
    unitName,
    slice: safeSlice,
  };
}

function tryParseBridgeJson(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const lines = raw.trim().split("\n");
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    if (!line.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === "object" && ("ok" in parsed || "text" in parsed || "error" in parsed)) {
        return {
          ok: Boolean(parsed.ok),
          text: typeof parsed.text === "string" ? parsed.text.trim() : "",
          error: typeof parsed.error === "string" && parsed.error.trim() ? parsed.error.trim() : null,
        };
      }
    } catch {
      // Skip non-JSON lines emitted by tools/wrapper.
    }
  }
  return null;
}

/**
 * Parses the structured JSON output from `herdr-voice-bridge.mjs`, checking stdout
 * first (scanning backwards to ignore any stray noise lines) and falling back to
 * the per-take `--result` JSON file so piped stdout truncation can never lose speech.
 */
export function parseVoiceBridgeResult(stdout, resultFileRaw = null) {
  const fromStdout = tryParseBridgeJson(stdout);
  if (fromStdout && (fromStdout.text || fromStdout.error || fromStdout.ok)) {
    if (fromStdout.text || !resultFileRaw) return fromStdout;
  }
  const fromFile = tryParseBridgeJson(resultFileRaw);
  if (fromFile) return fromFile;
  return fromStdout ?? { ok: false, text: "", error: null };
}

/**
 * Appends a transcribed voice snippet cleanly to the existing composer input text.
 */
export function mergeVoiceTranscript(existingText, transcriptText) {
  const clean = typeof transcriptText === "string" ? transcriptText.trim() : "";
  const base = typeof existingText === "string" ? existingText : "";
  if (!clean) return base;
  if (!base) return clean;
  const sep = /\s$/.test(base) ? "" : " ";
  return `${base}${sep}${clean}`;
}

/**
 * Decides how an unmodified `Enter` in the composer should interact with voice dictation:
 * - `"stop"`: dictation is actively starting/recording -> stop & transcribe (do NOT submit).
 * - `"swallow"`: dictation is already stopping/transcribing, or just finished within `cooldownMs`
 *   -> swallow so a duplicate/closing `Enter` never auto-submits before the user sees the text.
 * - `"pass"`: dictation is idle -> submit normally.
 */
export function shouldConsumeEnterForVoice({
  voiceState = "idle",
  stopping = false,
  justCompletedAt = 0,
  now = Date.now(),
  cooldownMs = 350,
} = {}) {
  const state = typeof voiceState === "string" ? voiceState : "idle";
  if (stopping || state === "stopping" || state === "transcribing") {
    return "swallow";
  }
  if (state !== "idle" && state !== "error") {
    return "stop";
  }
  if (typeof justCompletedAt === "number" && justCompletedAt > 0) {
    const elapsed = now - justCompletedAt;
    if (elapsed >= 0 && elapsed < cooldownMs) {
      return "swallow";
    }
  }
  return "pass";
}

/**
 * Debounces duplicate voice-toggle dispatches (e.g. when both Herdr `keys.json`
 * `nextCommand("voice-toggle")` and local `on_key_down("f8")` fire for one key press).
 */
export function shouldIgnoreDuplicateVoiceToggle({
  lastToggleAt = 0,
  now = Date.now(),
  debounceMs = 250,
} = {}) {
  if (typeof lastToggleAt !== "number" || lastToggleAt <= 0) return false;
  const elapsed = now - lastToggleAt;
  return elapsed >= 0 && elapsed < debounceMs;
}

/**
 * Extracts a concise single-line diagnostic from `herdr-voice-bridge.mjs` stderr
 * so unexpected bridge crashes never hide behind an opaque generic error badge.
 */
export function formatVoiceBridgeStderrError(stderr, exitCode = 1) {
  const fallback = Number.isInteger(exitCode)
    ? `Falló el dictado por voz (código ${exitCode})`
    : "Falló el dictado por voz";
  if (typeof stderr !== "string" || !stderr.trim()) return fallback;
  const lines = stderr
    .split(/\r?\n/)
    .map((line) => line.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").trim())
    .filter((line) => line && !line.startsWith("at ") && !line.startsWith("Node.js "));
  const explicitErr = lines.find((line) =>
    /^(?:[A-Z][A-Za-z]*Error|Error):/.test(line),
  );
  const chosen = explicitErr || lines[lines.length - 1] || "";
  if (!chosen) return fallback;
  return chosen.length > 120 ? `${chosen.slice(0, 117)}…` : chosen;
}
