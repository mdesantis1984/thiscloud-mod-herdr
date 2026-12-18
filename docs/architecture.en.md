# Thiscloud Mod Herdr Architecture

[Home](../README.en.md) · [Documentation](README.en.md) · [Español](architecture.md)

This document explains how Herdr mods, Pi extensions (for both Gentle Shell Pi and vanilla Pi), the bundled offline voice engine, and the optional Antigravity CLI bridge interoperate without mutating third-party binaries.

## Component overview

```mermaid
%%{init: {"theme": "base", "themeVariables": {"fontFamily": "ui-sans-serif, system-ui, sans-serif", "lineColor": "#6e7781", "textColor": "#1f2328", "edgeLabelBackground": "#ffffff"}}}%%
flowchart TB
  subgraph HERDR["Herdr Desktop (~/.config/herdr-app)"]
    TABS["mods/thiscloud-tabs<br/>Tab bar + herdr-panel-state/v1"]:::client
    PANEL["mods/thiscloud-gentle-panel<br/>GPUI Composer + Rail + Modals"]:::client
    VDATA["data/thiscloud-herdr-voice<br/>JS/Python ASR Runtime"]:::bridge
  end

  subgraph AGENTS["Discovered Pi Homes (~/.gentle-shell/* or ~/.pi/agent)"]
    SYNC["thiscloud-herdr-tui-sync.js<br/>TUI sync + desktop-feed/v1 fallback"]:::bridge
    MCP["thiscloud-herdr-mcp.js<br/>Catalog + per-session MCP toggles"]:::bridge
    TRANS["thiscloud-herdr-transcribe/<br/>Isolated faster-whisper runner"]:::bridge
  end

  subgraph IPC["Local On-Disk Contracts (0600 permissions)"]
    FEED["desktop/sessions/*.json<br/>gentle-shell.desktop-feed/v1"]:::data
    BRIDGE["desktop/bridge/*.json<br/>thiscloud.bridge-feed/v1"]:::data
    OUTBOX["desktop/actions/*<br/>send_prompt / abort / set_model"]:::data
  end

  TABS --> FEED
  PANEL <--> FEED
  PANEL <--> BRIDGE
  PANEL --> OUTBOX
  OUTBOX --> SYNC
  SYNC <--> FEED
  MCP <--> FEED
  PANEL <--> VDATA
  PANEL --> TRANS

  classDef client fill:#eef2ff,stroke:#4f46e5,color:#1e1b4b
  classDef bridge fill:#ecfdf5,stroke:#059669,color:#064e3b
  classDef data fill:#f3f4f6,stroke:#4b5563,color:#111827
```

## Dual compatibility: Gentle Shell Pi vs vanilla Pi

| Layer | Under Gentle Shell Pi | Under Vanilla Pi (`~/.pi/agent`) |
| --- | --- | --- |
| **Session feed** | Published by `gentle-desktop-feed`. The fallback in `thiscloud-herdr-tui-sync.js` stays 100% dormant when `GENTLE_SHELL_HOME` or a native snapshot is present. | `thiscloud-herdr-tui-sync.js` writes an atomic `0600` `gentle-shell.desktop-feed/v1` snapshot (model, context, usage, activity, commands) and removes it on shutdown. |
| **Composer dispatch** | `desktop/actions/` queue (`send_prompt`, `abort`, `set_model`, `set_thinking`, `submit_command`). | Same `desktop/actions/` contract handled by `thiscloud-herdr-tui-sync.js`. |
| **Providers & models** | Resolves `ModelRuntime` from `gentle-pi` and exposes `auth.json` + optional CLI bridges. | `providers-helper.mjs` resolves standalone `@earendil-works/pi-coding-agent` (global or `which pi`) and skips `provider-configs.mjs` cleanly. |
| **Sessions** | Resumes/creates tabs with `gentle-shell` and reads `>1 MiB` sessions via `head`/`tail` fallback. | Detects `/.pi/agent/` roots and launches `pi` automatically. |
| **Gentle-only views** | `Profiles`, `Review mode`, and `Updates` fully active. | Degrade gracefully when `gentle-shell` or `gentle-ai` are absent. |

## Offline voice dictation & media transcription

1. **Live dictation (`F8` / microphone button)**:
   - `scripts/install.mjs` deploys `extensions/thiscloud-herdr-voice/` to `~/.config/herdr-app/data/thiscloud-herdr-voice/` while preserving `node_modules/` across upgrades (zero runtime files inside `mods/`, avoiding Herdr hot-reload loops).
   - `scripts/herdr-voice-bridge.mjs` prioritizes the bundled runtime once `@picovoice/pvrecorder-node@1.2.9` is installed, with automatic fallback to legacy `settings.json` entries.
   - On Linux with `systemd --user`, every take runs outside Herdr's cgroup via `systemd-run --user --scope --quiet --collect --slice=pi-voice.slice`.
   - Automatic engine fallback (`PI_VOICE_ENGINE=auto`): `Parakeet TDT 0.6B v3 int8` on CPU (`sherpa-onnx`, 0 MB VRAM) → `Whisper NPU` → `Moonshine CPU`. Run `npm run setup:voice` (`scripts/setup-voice.mjs`) to bootstrap PvRecorder and Parakeet; `scripts/test-herdr-voice.mjs` validates both JS and Python engine internals 100% offline.
2. **Attachment transcription (`Audio` / `Video`)**:
   - `extensions/thiscloud-herdr-transcribe/runner.mjs` runs `herdr-transcribe.py` with `faster-whisper` via `uv run`, adding CUDA wheels only on Linux `x86_64` machines with an NVIDIA GPU and falling back cleanly to CPU elsewhere.

## Optional Antigravity CLI bridge (`pi-bridge-cli-agy`)

`Thiscloud Mod Herdr` does not require `pi-bridge-cli-agy` and never touches third-party tokens. When the official `agy` CLI or an `agy-account` item in `thiscloud.bridge-feed/v1` is detected:

- Providers displays a dedicated **Bridges CLI** section (separated from Subscriptions and API Keys).
- It invokes only `agy login --status`, `agy login`, and `agy logout`, never reading or writing secrets in `auth.json`.
- When `agy-account` reports `degraded`, the `INTEGRATIONS` card offers a quick **Iniciar sesión** action.

## Herdr / GPUI technical invariants

- **Zero third-party mutation**: never edit installed `herdr-app`, `herdr-core`, `gentle-pi`, or `pi-bridge-cli-agy` files.
- **`checking()` guard**: every view guards side effects inside `init()` so `herdr-app check` remains pure and deterministic.
- **No `setTimeout` in QuickJS**: mods use `cx.timer.after` / `cx.timer.every`.
- **`key_context` descendant predicates**: use `>` (`ThiscloudComposerInput > Input`) with dynamic wrapper contexts so workspace inputs are never hijacked.
- **CAS persistence & `1 MiB` cap**: update existing files via `readTextFile → merge → writeTextFile(path, payload, expected)` and use bounded reads for large `.jsonl` sessions.
- **Live scalable typography**: every view in `thiscloud-gentle-panel` and `thiscloud-tabs` subscribes to `shared("thiscloud.typographyPrefs.v1")` and scales text through `resolveUiFontScaler` (`typography-model.js` / `thiscloud-tabs/typography.js`), enforced by a repo-wide static guard in `scripts/test-gentle-composer.mjs` banning raw numeric `.text_size(...)` literals.
- **Forward-compatible telemetry**: `feed.js` accepts minor `v1.<minor>` schemas and preserves additive fields (`statuses`, `integrations`); To Do and the Activity Rail trust `progress.open` for future terminal states (such as `dropped`), and every `matchSessionSnapshot` call in `main.js` enforces `excludeTerminalPids` via `buildMatchTarget()`.
- **Generic multi-home `+` menu**: `mods/thiscloud-tabs/` (`new-menu-model.js` + `main.js`) provides its own `+` popup without mutating Herdr's shipped `mods/new-menu`, auto-discovers every existing Gentle Shell/Pi home (`~/.gentle-shell/config.json`, sibling `~/.gentle-shell*`/`~/.pi*`, and `<appHome>/gentle-shell-roots.json`), launches in one click via detected shell wrapper or direct `--home`, and lets users add/remove custom homes with CAS persistence synced with `feed.js` and `panel-state.js`.
