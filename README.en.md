# Thiscloud Mod Herdr

> **Your Herdr desktop for Gentle Shell Pi and vanilla Pi: native GPUI composer, sessions/MCP sidebar, and self-contained offline voice dictation.**

Open-source extension for [Herdr](https://herdr.dev) built on top of [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell). Works with both **Gentle Shell Pi** (multi-home) and **vanilla Pi** (`@earendil-works/pi-coding-agent` standalone), without mutating third-party binaries and shipping its own offline speech-to-text engine (`Parakeet CPU` / `Whisper` / `Moonshine`).

[Documentation](docs/README.en.md) · [Architecture](docs/architecture.en.md) · [Agent Skill](skill/thiscloud-mod-herdr/SKILL.md) · [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell) · [Herdr](https://herdr.dev) · [Español](README.md) | [English](README.en.md)

[![CI](https://github.com/mdesantis1984/thiscloud-mod-herdr/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/mdesantis1984/thiscloud-mod-herdr/actions/workflows/ci.yml) `package version: 0.5.0` · `Node >= 22` · `MIT` · `Spanish UI`

## Problem & what it solves

Running Pi coding agents in a terminal usually forces a tradeoff between TUI speed and desktop ergonomics (parallel subagents, media attachments, persistent prompt history, per-session MCP controls, and live voice dictation). **Thiscloud Mod Herdr** brings that experience natively into Herdr Desktop:

- **Works on both Gentle Shell Pi and vanilla Pi**: under Gentle Shell it consumes `gentle-shell.desktop-feed/v1`; under standalone Pi `thiscloud-herdr-tui-sync.js` activates a lightweight `0600` feed fallback that stays completely dormant whenever Gentle Shell is active.
- **Bundled offline voice & media transcription**: ships the local dictation runtime in `extensions/thiscloud-herdr-voice/` (Parakeet TDT 0.6B v3 int8 on CPU with 0 MB VRAM by default) plus `faster-whisper` audio/video transcription, isolated outside Herdr's cgroup.
- **Zero third-party binary mutation**: installs cleanly into `~/.config/herdr-app/` and auto-discovered Pi/Gentle Shell homes with reversible `--dry-run`, `--status`, and `--uninstall`.
- **Decoupled from external bridges**: if you separately install the optional `pi-bridge-cli-agy` (`agy`) CLI bridge, Providers and Integrations detect it and expose official CLI sign-in/sign-out without touching `auth.json`; otherwise that section stays hidden.

## Project status

| Dimension | Current status |
| --- | --- |
| **Implemented** | `thiscloud-herdr` layout, `thiscloud-gentle-panel` and `thiscloud-tabs` mods, 9 live Gentle GPUI theme presets (`Import`/`Export JSON`), composer upward quick menu, Typography Reading Desk, Gentle Shell Pi + vanilla Pi support, Pi extensions (`tui-sync`, `mcp`, `transcribe`, `voice`), reconstructed changelog (`CHANGELOG.md` + Thiscloud Center style What's New UI), and dual installer (`bootstrap.mjs` + in-Herdr profiles). |
| **Verified** | `npm run check` (`150+` unit tests + Markdown link validation), `herdr-app check` on both mods, live isolated `Xvfb` UI verification, and AppSec gate (LabSecurity: 0 blocking, 0 secrets). |
| **Published** | Integration branch `develop` (`package.json` `0.5.0`). Promotion to `main` and public release tag pending final sign-off. |
| **Planned** | Official release promotion to `main` and flipping repository visibility to public. |

## Quick proof

Requirements: **Herdr Desktop**, **Node.js >= 22**, and either **Gentle Shell Pi** or **vanilla Pi** (`@earendil-works/pi-coding-agent`).

```bash
git clone https://github.com/mdesantis1984/thiscloud-mod-herdr.git
cd thiscloud-mod-herdr

# 1. Verify tests and local Markdown links
npm run check

# 2. Option 1 (full bootstrap): pick vanilla Pi or Gentle Stack
npm run bootstrap -- --profile pi --with-voice      # Herdr + Thiscloud Mod + Pi
npm run bootstrap -- --profile gentle --with-voice  # Herdr + Thiscloud Mod + Gentle Stack

# Or install only the mod on an existing Herdr (Option 2 is also available inside Settings → Updates)
npm run install:herdr
node scripts/install.mjs --status
npm run bootstrap -- --status

# 3. Verify Herdr loads both mods cleanly
herdr-app check ~/.config/herdr-app/mods/thiscloud-gentle-panel
herdr-app check ~/.config/herdr-app/mods/thiscloud-tabs

# 4. (Optional) Bootstrap offline CPU voice dictation (Parakeet TDT v3 int8, ~641 MB)
npm run setup:voice
```

**Observable success signals:**

- `npm run check` exits `0` with `fail 0` and `Enlaces locales de Markdown: OK`.
- `node scripts/install.mjs --status` reports `Status: installed` and `ok` for layout, theme, mods, `f8` keybinding, and voice runtime.
- `herdr-app check` exits `0` and `herdr-app status` reports `"errors": []`.
- Opening Herdr on layout `thiscloud-herdr` with a `gentle-shell` or `pi` tab renders the bottom composer, the `42px` right activity rail, and `F8` dictation.

## Architecture & compatibility

```mermaid
%%{init: {"theme": "base", "themeVariables": {"fontFamily": "ui-sans-serif, system-ui, sans-serif", "lineColor": "#6e7781", "textColor": "#1f2328", "edgeLabelBackground": "#ffffff"}}}%%
flowchart LR
  UI["Herdr Desktop<br/>thiscloud-gentle-panel + thiscloud-tabs"]:::client
  SYNC["Pi Extensions<br/>tui-sync + mcp + transcribe"]:::bridge
  VOICE["Offline Voice Engine<br/>herdr-voice-bridge + pi-voice.slice"]:::bridge
  GS["Gentle Shell Pi<br/>~/.gentle-shell/agent"]:::provider
  PI["Vanilla Pi<br/>~/.pi/agent"]:::provider
  AGY["Antigravity CLI (optional)<br/>agy login/logout"]:::provider
  STATE["Local 0600 Feeds<br/>desktop-feed/v1 + bridge-feed/v1"]:::data

  UI <--> STATE
  SYNC <--> STATE
  GS --> SYNC
  PI --> SYNC
  UI <--> VOICE
  UI -. optional detection .-> AGY

  classDef client fill:#eef2ff,stroke:#4f46e5,color:#1e1b4b
  classDef bridge fill:#ecfdf5,stroke:#059669,color:#064e3b
  classDef provider fill:#fff7ed,stroke:#d97706,color:#7c2d12
  classDef data fill:#f3f4f6,stroke:#4b5563,color:#111827
```

| Environment | Support level | Notes |
| --- | --- | --- |
| **Gentle Shell Pi** | Full | Composer, subagents, permissions, effort, models, profiles, providers, per-session MCP, sessions, voice, and stack updater. |
| **Vanilla Pi (`pi`)** | Full for core Pi features | Automatic `desktop-feed/v1` fallback, composer, attachments, transcription, offline voice, per-session MCP, sessions (`pi`), models, and standalone providers. Gentle-only modals (`Profiles`, `Updates`, `Review mode`) degrade gracefully. |
| **Offline voice (`F8` / mic)** | Bundled | Shipped in `extensions/thiscloud-herdr-voice/`; isolated under `pi-voice.slice` on Linux systemd and defaults to `Parakeet CPU` (`0 MB` VRAM). |
| **`pi-bridge-cli-agy` (`agy`)** | Optional & separate | Not required. Shown in Providers / Integrations only when `agy` is installed or configured. |

See [Architecture](docs/architecture.en.md) for protocol and security details.

## Use it from an agent

This repository ships a portable agent skill in [`skill/thiscloud-mod-herdr/`](skill/thiscloud-mod-herdr/SKILL.md) so any coding agent can install, verify, and troubleshoot the mod safely.

Symlink it into your agent:

```bash
# Claude Code
ln -s "$PWD/skill/thiscloud-mod-herdr" "$HOME/.claude/skills/thiscloud-mod-herdr"

# Codex CLI
ln -s "$PWD/skill/thiscloud-mod-herdr" "$HOME/.codex/skills/thiscloud-mod-herdr"

# Shared cross-agent directory
ln -s "$PWD/skill/thiscloud-mod-herdr" "$HOME/.agents/skills/thiscloud-mod-herdr"
```

Copy-pasteable prompt:

```text
Use the local skill at skill/thiscloud-mod-herdr/SKILL.md to install Thiscloud Mod Herdr on my machine, verify both mods pass herdr-app check with zero errors, and check whether offline voice needs npm run setup:voice.
```

## Capabilities & limits

- **Included**: native GPUI composer with animated 3D mascot + multi-agent rotation and count badge, upward quick-actions dropdown (`Nueva sesión`, `Recargar`, `Configuración`, `Salir`), 9 live Gentle GPUI theme presets with live accent editor and JSON Import/Export, Typography Reading Desk, Thiscloud Center style Changelog ([`CHANGELOG.md`](CHANGELOG.md)), persistent prompt history, `/`/`@`/`!` autocomplete, media attachments (`Image`, `Audio`, `Video`) with local `faster-whisper` transcription, 8-section activity rail, floating modals, and offline dictation with live spectral waveform.
- **Explicit limits**:
  - Live themes use native Herdr `app.theme` without GPU blur or 60fps animated scenes to keep memory and CPU usage minimal.
  - UI copy is written in Rioplatense Spanish; code identifiers and tests are in English.
  - ASR model weights (`Parakeet` ~641 MB, `faster-whisper`) are not stored in Git and are downloaded locally on demand via `npm run setup:voice` or attachment transcription.
  - Cgroup memory isolation (`systemd-run --slice=pi-voice.slice`) applies on Linux with `systemd --user`; non-systemd environments fall back cleanly to direct Node execution.

## Explore the repository

| Path | Responsibility |
| --- | --- |
| `mods/thiscloud-gentle-panel/` | GPUI composer, right activity rail, cards, floating modals, icons, and feed readers. |
| `mods/thiscloud-tabs/` | Tab bar and live panel-state sync published to Pi sessions. |
| `layouts/` | `thiscloud-herdr.json` layout for Herdr Desktop. |
| `themes/` | `rosefall-pink.json` theme. |
| `extensions/` | Pi extensions: `thiscloud-herdr-tui-sync.js`, `thiscloud-herdr-mcp.js`, `thiscloud-herdr-transcribe/`, and `thiscloud-herdr-voice/`. |
| `scripts/` | Installer (`install.mjs`), voice bootstrap (`setup-voice.mjs`), voice bridge (`herdr-voice-bridge.mjs`), stack updater (`herdr-stack-updater.mjs`), checks, and 8 test suites. |
| `skill/thiscloud-mod-herdr/` | Portable agent skill with installation and troubleshooting references. |
| `docs/` | Bilingual documentation index, detailed architecture, and repository governance. |
| `.github/` | Issue/PR templates, PR policy, and CI workflows. |

Before contributing, read [`CONTRIBUTING.md`](CONTRIBUTING.md), [`SECURITY.md`](SECURITY.md), and [repository governance](docs/governance.md).

## Acknowledgments & license

This project builds on open-source work that deserves explicit credit:

- [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell) (Alan Buscaglia / Gentleman Programming) as the original Herdr mod foundation.
- [Herdr](https://herdr.dev) as the extensible GPUI terminal desktop.
- Pi (Mario Zechner) as the underlying agent runtime powering both vanilla Pi and Gentle Shell.
- Lucide Icons (ISC), Picovoice PvRecorder (Apache-2.0), k2-fsa `sherpa-onnx` (Apache-2.0), NVIDIA Parakeet TDT (CC-BY-4.0), and `faster-whisper` / `CTranslate2` (MIT).

Licensed under **MIT** (`Copyright (c) 2026 Thiscloud`, retaining `Copyright (c) 2025 Mario Zechner`). See [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
