export const DEFAULT_VOICE_SLICE = "pi-voice.slice";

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
