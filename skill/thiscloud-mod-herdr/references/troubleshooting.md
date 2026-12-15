# Troubleshooting Reference

## Herdr does not show the composer or right sidebar
- Switch Herdr to the `thiscloud-herdr` layout (`herdr-app do layout.switch --name thiscloud-herdr`).
- Confirm the focused terminal is running `gentle-shell` or `pi` and run `herdr-app status` to check `"errors": []`.

## Vanilla Pi shows "Sin modelo" or no live stats
- Verify `extensions/thiscloud-herdr-tui-sync.js` is installed under `~/.pi/agent/extensions/` (`node scripts/install.mjs --status`).
- Clear `~/.cache/pi-tmp/jiti` and restart the `pi` session (or run `/reload` when idle).
- Confirm `~/.pi/agent/desktop/sessions/` contains a live `*.json` snapshot while Pi is open.

## Voice dictation (`F8`) reports missing `pvrecorder` or model
- Run `node scripts/install.mjs --status` and look at the `voice runtime` line.
- Run `npm run setup:voice` to install `@picovoice/pvrecorder-node@1.2.9` into `~/.config/herdr-app/data/thiscloud-herdr-voice/` and provision the CPU Parakeet model.
- On Linux, verify `systemd --user` is reachable if you expect `pi-voice.slice` cgroup isolation; without systemd, the bridge falls back to direct Node execution.

## Audio/video attachment transcription fails on non-NVIDIA systems
- `extensions/thiscloud-herdr-transcribe/runner.mjs` automatically omits NVIDIA CUDA wheels when no NVIDIA GPU is detected.
- Ensure `uv` is on `PATH` (`uv --version`).

## `Antigravity CLI` does not appear in Providers
- This integration is optional and only appears when the official `agy` binary is on `PATH` or `pi-bridge-cli-agy` is configured in the active agent home.
- Run `agy login --status` in a terminal to verify CLI health independently.
