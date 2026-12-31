# Troubleshooting Reference

## Herdr does not show the composer, sidebar, or right panel
- Switch Herdr to the `thiscloud-herdr` layout (`herdr-app do layout.switch --name thiscloud-herdr`).
- Confirm all 3 mods pass validation:
  ```bash
  herdr-app check ~/.config/herdr-app/mods/thiscloud-gentle-panel
  herdr-app check ~/.config/herdr-app/mods/thiscloud-tabs
  herdr-app check ~/.config/herdr-app/mods/thiscloud-sidebar
  herdr-app status
  ```
- Confirm `herdr-app status` returns `"errors": []`.

## Vanilla Pi shows "Sin modelo" or no live stats
- Verify `extensions/thiscloud-herdr-tui-sync.js` is installed under `~/.pi/agent/extensions/` (`node tools/install.mjs --status`).
- Clear `~/.cache/pi-tmp/jiti` and restart the `pi` session (or send `/reload` when `idle`).
- Confirm `~/.pi/agent/desktop/sessions/` contains a live `*.json` snapshot while Pi is open.

## Voice dictation (`F8`) reports missing `pvrecorder` or model
- Run `node tools/install.mjs --status` and inspect the `voice runtime` and `TinyASR` lines.
- Run `npm run setup:voice` to install `@picovoice/pvrecorder-node@1.2.9` into `~/.config/herdr-app/data/thiscloud-herdr-voice/` and build/download **Telegram TinyASR INT4** (`~45 MB`, `0 MB` VRAM) into `~/.gentle-shell/voice-tinyasr/` (requires `cargo` + `git`; use `node runtime/setup-voice.mjs --engine parakeet` if you prefer the optional Python/ONNX Parakeet fallback).
- On Linux, verify `systemd --user` is reachable if you expect `pi-voice.slice` cgroup isolation; without systemd, the bridge falls back to direct execution.

## Audio/video attachment transcription fails or falls back
- In `auto` mode, `extensions/thiscloud-herdr-transcribe/runner.mjs` uses `thiscloud-tinyasr` (requires `ffmpeg` on `PATH`, runs 100% on CPU with `0 MB` VRAM) and falls back to `faster-whisper` when TinyASR is not installed or when `whisper` is selected in Settings.
- For the optional `faster-whisper` fallback on non-NVIDIA systems, `runner.mjs` automatically omits NVIDIA CUDA wheels and requires `uv` on `PATH` (`uv --version`).

## A CLI bridge shows "Requiere inicio de sesión" in Integrations
- Click the compact sign-in button directly on the row inside **Integraciones** or open **Proveedores → Bridges CLI** to launch the official sign-in flow for that bridge.
- `Thiscloud Mod Herdr` is provider-agnostic: optional CLI bridges only appear when detected on your machine or active agent home.

## An MCP server stays stale after rotating an API key or OAuth token
- Click the inline reconnect button (`↻`) on the server row in **MCP Servers** (or run `/mcp reconnect <server>`). `thiscloud-herdr-mcp.js` clears cached config/auth values and reconnects without restarting Herdr.
