<p align="center">
  <img src="docs/assets/brand/thiscloud-mod-herdr-hero.png" width="100%" alt="Thiscloud Mod Herdr hero banner: official Thiscloud robot mascot standing over a glowing horizon with terminal, microphone, and MCP node icons, alongside the title Thiscloud Mod Herdr, the tagline Your GPUI desktop for Pi agents., and badges for Gentle Shell & Pi, 9 Live Themes, and Offline Voice.">
</p>

# Thiscloud Mod Herdr

> **Your native GPUI desktop in Herdr for Gentle Shell Pi and vanilla Pi: visual composer, sessions & MCP sidebar, 9 live themes, and self-contained offline voice dictation.**

Open-source extension for [Herdr](https://herdr.dev) built on top of [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell). Works with both **Gentle Shell Pi** (multi-home) and **vanilla Pi** (`@earendil-works/pi-coding-agent` standalone), without mutating third-party binaries and with fully reversible installation.

[Showcase](#how-it-looks-installed) · [What's Included](#whats-included) · [Install](#how-to-install) · [Architecture](#architecture--compatibility) · [Documentation](docs/README.en.md) · [Agent Skill](skill/thiscloud-mod-herdr/SKILL.md) · [Español](README.md) | [English](README.en.md)

<p align="center">
  <a href="https://github.com/mdesantis1984/thiscloud-mod-herdr/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/mdesantis1984/thiscloud-mod-herdr/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-334155"></a>
  <img alt="Node >= 22" src="https://img.shields.io/badge/Node-%3E%3D22-455a64?logo=nodedotjs&logoColor=white">
  <a href="https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/tag/v0.8.0"><img alt="Release v0.8.0" src="https://img.shields.io/badge/release-v0.8.0-455a64"></a>
</p>
<p align="center">
  <img alt="Gentle Shell Pi and Vanilla Pi" src="https://img.shields.io/badge/runtime-Gentle_Shell_%2B_Vanilla_Pi-6a1b9a">
  <img alt="9 live themes" src="https://img.shields.io/badge/live_themes-9_GPUI_presets-6a1b9a">
  <img alt="Offline voice" src="https://img.shields.io/badge/offline_voice-Parakeet_CPU_%7C_0MB_VRAM-6a1b9a">
</p>

Built for developers who run Pi coding agents in the terminal every day and want desktop visibility without giving up TUI speed or mutating their base installation.

## Problem & key advantages

Running Pi agents purely in a terminal forces a tradeoff between TUI agility and desktop ergonomics (seeing parallel subagents, attaching images/audio/video, inspecting Git diffs, toggling MCP servers per session, and dictating prompts without cloud voice dependencies). **Thiscloud Mod Herdr** brings both together natively inside Herdr Desktop:

| Pain point in plain TUI | How Thiscloud Mod Herdr solves it |
| --- | --- |
| Long prompts in a single input line, no media attachments, no voice input | **Native GPUI Composer** with multiline editing, persistent per-session prompt history, `/`/`@`/`!` autocomplete, media attachments (`Image`, `Audio`, `Video`), local `faster-whisper` transcription, and offline `F8` dictation. |
| Subagents, tasks, Git changes, and context usage get buried in terminal scrollback | **8-section Activity Rail** (`Files`, `Changes`, `To Do`, `Agents`, `Stats`, `Integrations`, `MCP Servers`, `Sessions`) with live status badges and draggable floating windows. |
| Enabling or disabling MCP servers means editing JSON and restarting sessions | **Per-session MCP panel** with live toggles, filters (`Active`, `Inactive`, `Session`), `codemode` controls, and a tool inspector without modifying global config. |
| Switching themes or typography requires manual config edits and reloads | **9 live Gentle GPUI theme presets**, live accent editor, `Import`/`Export JSON`, installed font pickers, and an interactive **Reading Desk** with 0% GPU blur overhead. |
| Customizing desktop tools often patches binaries or breaks active sessions | **Zero third-party binary mutation**: everything installs into `~/.config/herdr-app/` and auto-discovered Pi/Gentle Shell homes, with reversible `--dry-run`, `--status`, and `--uninstall`. |

## How it looks installed

> All screenshots below were captured live in an isolated Herdr instance (`Xvfb`) running a fictional demo repository (`pulse-weather-cli`), with zero personal data exposed.

### Full desktop workspace (`Rosefall Pink`)

<p align="center">
  <img src="docs/assets/screenshots/workspace-overview.png" width="100%" alt="Main workspace of Thiscloud Mod Herdr in Rosefall Pink theme: active Gentle Shell Pi terminal on pulse-weather-cli, bottom GPUI composer with animated 3D mascot, model/effort/cost chips, per-session MCP Servers panel, and 8-section Activity Rail.">
</p>

*Active Gentle Shell Pi terminal + bottom GPUI composer with animated 3D mascot (`Verifier`), model picker (`Claude Sonnet 4.5`), thinking effort (`high`), context gauge, session cost (`$ 0.14`), offline voice dictation (`F8`), right-side **MCP Servers** panel, and the 8-section **Activity Rail** with live badges.*

### Key views at a glance

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/live-themes-settings.png" width="100%" alt="Themes and Colors settings showing 9 live Gentle GPUI theme presets">
      <br><strong>9 live Gentle GPUI theme presets</strong><br>
      Switch instantly between <code>Rosefall Pink</code>, <code>Gentleman-Cute</code>, <code>Gentleman-Sexy</code>, <code>Gentle</code>, <code>Gentle Light</code>, <code>Studio</code>, <code>Studio Light</code>, <code>Clay</code>, and <code>Clay Light</code>, with a live accent editor and JSON <code>Import</code>/<code>Export</code>.
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/typography-reading-desk.png" width="100%" alt="Typography and Windows settings with live Reading Desk in Studio theme">
      <br><strong>Live typography & Reading Desk (<code>Studio</code> theme)</strong><br>
      Tune UI size (<code>10–20 px</code>), terminal/code size (<code>10–28 px</code>), and global zoom with installed font pickers (<code>IBM Plex Sans</code> + <code>Lilex</code>) and an instant live preview.
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/voice-waveforms.png" width="100%" alt="Voice dictation and waveform settings showing 3 spectral animations">
      <br><strong>Offline voice (<code>F8</code>) & 3 spectral waveforms</strong><br>
      Self-contained local ASR engine (<code>Parakeet CPU</code> at <code>0 MB</code> VRAM by default, <code>Whisper</code>, or <code>Moonshine</code>) isolated under <code>pi-voice.slice</code> with 3 live waveforms: <em>Spectrum Glow</em>, <em>Neon Ribbon</em>, and <em>Aurora Doble</em>.
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/integrations-modules.png" width="100%" alt="Integrations and module installation view featuring official brand icons">
      <br><strong>Modular setup & Integrations with official icons</strong><br>
      Manage profiles (<code>Gentle Stack</code> or <code>Pi standalone</code>), guided offline voice setup, and official <code>GitHub CLI</code> authentication (upgrading from <code>60</code> to <code>5,000 req/h</code> with ETag <code>304</code> caching), using official third-party brand-kit icons.
    </td>
  </tr>
</table>

<details>
<summary><strong>View composer upward quick menu & per-session MCP controls</strong></summary>
<br>
<p align="center">
  <img src="docs/assets/screenshots/mcp-servers-and-quick-menu.png" width="100%" alt="Upward Quick Actions dropdown in the composer alongside the per-session MCP Servers panel">
</p>
<p><em>The composer quick-actions chip opens upward with <code>Nueva sesión</code>, <code>Recargar</code>, <code>Configuración</code>, and <code>Salir</code> without clipping the model selector or session cost.</em></p>
</details>

## What's included

- **Native GPUI Composer**: animated 3D mascot with multi-agent rotation and active subagent count badge, upward quick-actions menu (`Nueva sesión`, `Recargar`, `Configuración`, `Salir`), persistent per-session prompt history (`↑`/`↓`), uncapped `/`/`@`/`!` autocomplete, dedicated popovers for `Context`, `$ Usage`, `Effort`, `Permissions`, and live model switching.
- **8-section Activity Rail + 4 utilities**: one-click access to `Files` (with floating viewer for images, SVG, Markdown/HTML, and deterministic formatter), `Changes` (structured diff viewer), `To Do`, `Agents` (thread inspector + cancel), `Stats`, `Integrations`, `MCP Servers`, and `Sessions`, plus quick actions for `Profiles`, `Providers`, `Usage`, and `Settings`.
- **Both Gentle Shell Pi and vanilla Pi**: consumes `gentle-shell.desktop-feed/v1` under Gentle Shell, and activates a lightweight `0600` fallback (`thiscloud-herdr-tui-sync.js`) on standalone Pi (`@earendil-works/pi-coding-agent`) that stays dormant whenever Gentle Shell is active.
- **Bundled offline voice & media transcription**: local dictation engine in `extensions/thiscloud-herdr-voice/` (`Parakeet TDT 0.6B v3 int8` on CPU with `0 MB` VRAM by default) plus `faster-whisper` audio/video transcription, memory-isolated outside Herdr's cgroup on Linux `systemd`.
- **Live themes, typography & What's New**: 9 Gentle GPUI presets via `app.theme`, live accent editor, `Import`/`Export JSON`, live font pickers + Reading Desk, `main`-channel stack updater with live EOF streaming console, and a dedicated **What's New / Changelog** view ([`CHANGELOG.md`](CHANGELOG.md)).
- **Decoupled from external bridges**: if you separately install the optional `pi-bridge-cli-agy` (`agy`) bridge, Providers and Integrations detect the official CLI and expose sign-in/sign-out without touching `auth.json`; otherwise that section stays hidden.

## Project status

Published version: **`v0.8.0`**. Each state is kept separate on purpose:

| Dimension | Current status |
| --- | --- |
| **Implemented** | `thiscloud-herdr` layout, `thiscloud-gentle-panel`, `thiscloud-tabs`, and `thiscloud-sidebar` mods (no top search bar, `Activos`/`Inactivos` collapsible Spaces grouping with inline search, and right-click context menus on `Agents` and `Spaces`), GPUI composer with suppressed TUI paste/input guard and non-intrusive bottom auto-scroll (5-min idle return), 15-min offline voice dictation with zero-flicker streaming, hot-reloaded native replacements dictionary + Settings CRUD (66 curated dev/AI rules) and `takes.jsonl` telemetry, QuickJS anti-OOM hardening (`close()` cleanup + dead-PID MCP snapshot pruning), 9 live theme presets, live typography scaling + Reading Desk, official brand-kit icons, Gentle Shell Pi + vanilla Pi support, Pi extensions (`tui-sync`, `mcp`, `transcribe`, `voice`), structured UI updater with live console, [`CHANGELOG.md`](CHANGELOG.md) + What's New view, and dual installer (`bootstrap.mjs` + in-Herdr modules). |
| **Verified** | `npm run check` (`211` unit tests across 11 suites —including `thiscloud-sidebar`, TUI paste guard & auto-scroll, QuickJS/MCP anti-OOM, voice streaming/replacements, forward-compatible telemetry/To Do, multi-home `+` menu, and repo-wide typography guard— + local Markdown link validation), `herdr-app check` on all 3 mods, live isolated `Xvfb` UI verification & screenshots, and AppSec gate (LabSecurity: 0 blocking, 0 secrets). |
| **Published** | Official release [`v0.8.0`](https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/tag/v0.8.0) on `main` as a public MIT-licensed repository. |
| **Planned** | Next incremental improvements on `develop` following Gitflow. |

## How to install

### Prerequisites

- **Herdr Desktop** ([herdr.dev](https://herdr.dev))
- **Node.js >= 22**
- **Gentle Shell Pi** or **vanilla Pi** (`@earendil-works/pi-coding-agent`)

### Option 1: Full bootstrap (from scratch)

Pick the profile you want provisioned alongside the mod and offline voice runtime:

```bash
git clone https://github.com/mdesantis1984/thiscloud-mod-herdr.git
cd thiscloud-mod-herdr

# Vanilla Pi profile (Herdr + Thiscloud Mod + standalone Pi + offline voice)
npm run bootstrap -- --profile pi --with-voice

# Or Gentle Stack profile (Herdr + Thiscloud Mod + Gentle Shell/AI/Engram + offline voice)
npm run bootstrap -- --profile gentle --with-voice
```

### Option 2: Install only the mod on an existing Herdr setup

```bash
git clone https://github.com/mdesantis1984/thiscloud-mod-herdr.git
cd thiscloud-mod-herdr

# 1. Verify tests and local Markdown links
npm run check

# 2. Install layout, themes, mods, and Pi extensions across discovered homes
npm run install:herdr

# 3. Verify install status and clean Herdr mod loading
node scripts/install.mjs --status
herdr-app check ~/.config/herdr-app/mods/thiscloud-gentle-panel
herdr-app check ~/.config/herdr-app/mods/thiscloud-tabs

# 4. (Optional) Bootstrap offline CPU voice dictation (Parakeet TDT v3 int8, ~641 MB)
npm run setup:voice
```

> Preview changes without writing files via `node scripts/install.mjs --dry-run` or remove cleanly via `node scripts/install.mjs --uninstall`. Inside Herdr, `Settings → Integrations → Installation & modules` also lets you add `Gentle Stack`, `Pi standalone`, or offline voice at any time.

### Observable success signals

- `npm run check` exits `0` with `# fail 0` and `Enlaces locales de Markdown: OK`.
- `node scripts/install.mjs --status` reports `Status: installed` and `ok` for layout, themes, mods, `f8` keybinding, and voice runtime.
- `herdr-app check` exits `0` for both mods and `herdr-app status` returns `"errors": []`.
- Opening Herdr on layout `thiscloud-herdr` with a `gentle-shell` or `pi` tab renders the bottom composer, the `42px` right Activity Rail, and `F8` dictation.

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
| **Gentle Shell Pi** | Full | Composer, subagents, permissions, effort, models, profiles, providers, per-session MCP, sessions, offline voice, and `main`-channel stack updater. |
| **Vanilla Pi (`pi`)** | Full for core Pi features | Automatic `desktop-feed/v1` fallback, composer, attachments, transcription, offline voice, per-session MCP, sessions (`pi`), models, and standalone providers. Gentle-only views (`Profiles`, `Updates`, `Review mode`) degrade gracefully without breaking the UI. |
| **Offline voice (`F8` / mic)** | Bundled | Shipped in `extensions/thiscloud-herdr-voice/`; isolated under `pi-voice.slice` on Linux `systemd` and defaults to `Parakeet CPU` (`0 MB` VRAM). |
| **`pi-bridge-cli-agy` (`agy`)** | Optional & separate | Not required. Shown in Providers and Integrations only when `agy` is installed or configured. |

See [Architecture](docs/architecture.en.md) for feed contracts, `0600` permissions, isolation, and security boundaries.

## Capabilities & limits

| Capability | Evidence | Explicit limit |
| --- | --- | --- |
| Native GPUI Composer, 8-section Activity Rail, and floating windows | [`mods/thiscloud-gentle-panel/`](mods/thiscloud-gentle-panel/mod.json) | UI copy is written in Rioplatense Spanish; code identifiers and tests are in English. |
| 9 live themes + live typography & Reading Desk | [`themes/`](themes/rosefall-pink.json) · [`CHANGELOG.md`](CHANGELOG.md) | Uses native Herdr `app.theme` without GPU blur or 60 fps scenes to keep RAM and battery impact minimal. |
| Offline dictation & local transcription (`Parakeet` / `faster-whisper`) | [`extensions/thiscloud-herdr-voice/`](extensions/thiscloud-herdr-voice/README.md) | ASR model weights (`Parakeet` ~641 MB, `faster-whisper`) are not stored in Git and are downloaded locally on demand via `npm run setup:voice` or attachment transcription. |
| Voice memory cgroup isolation (`pi-voice.slice`) | [Architecture](docs/architecture.en.md) | Applies on Linux with `systemd --user`; non-systemd environments fall back cleanly to direct Node execution. |
| Multi-home auto-discovery & reversible installation | [`scripts/install.mjs`](scripts/install.mjs) · [`scripts/bootstrap.mjs`](scripts/bootstrap.mjs) | Requires Node.js `>= 22`; never modifies distributed `herdr-app`, `herdr-core`, or `gentle-pi` binaries. |

## Explore the repository

| Path | Responsibility |
| --- | --- |
| [`mods/thiscloud-gentle-panel/`](mods/thiscloud-gentle-panel/mod.json) | GPUI composer, right Activity Rail, cards, floating windows, official brand icons, and feed readers. |
| [`mods/thiscloud-tabs/`](mods/thiscloud-tabs/mod.json) | Tab bar and isolated active-panel state sync published to Pi sessions. |
| [`layouts/`](layouts/thiscloud-herdr.json) | `thiscloud-herdr.json` layout for Herdr Desktop. |
| [`themes/`](themes/rosefall-pink.json) | Live Gentle GPUI theme presets (`rosefall-pink.json` and variants). |
| [`extensions/`](extensions/thiscloud-herdr-tui-sync.js) | Pi extensions: `thiscloud-herdr-tui-sync.js`, `thiscloud-herdr-mcp.js`, `thiscloud-herdr-transcribe/`, and `thiscloud-herdr-voice/`. |
| [`scripts/`](scripts/install.mjs) | Installer (`install.mjs`), bootstrap (`bootstrap.mjs`), voice (`setup-voice.mjs`, `herdr-voice-bridge.mjs`), updater (`herdr-stack-updater.mjs`), checks, and 9 test suites. |
| [`skill/thiscloud-mod-herdr/`](skill/thiscloud-mod-herdr/SKILL.md) | Portable agent skill with installation and troubleshooting references. |
| [`docs/`](docs/README.en.md) | Bilingual documentation index, [architecture](docs/architecture.en.md), [governance](docs/governance.md), hero cover art, and showcase screenshots. |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`SECURITY.md`](SECURITY.md) · [`CHANGELOG.md`](CHANGELOG.md) | Contribution workflow, security policy, and release history. |

## Acknowledgments & license

This project builds on open-source work that deserves explicit credit:

- [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell) (Alan Buscaglia / Gentleman Programming) as the original Herdr mod foundation.
- [Herdr](https://herdr.dev) as the extensible GPUI terminal desktop.
- Pi (Mario Zechner) as the underlying agent runtime powering both vanilla Pi and Gentle Shell.
- Lucide Icons (ISC), Picovoice PvRecorder (Apache-2.0), k2-fsa `sherpa-onnx` (Apache-2.0), NVIDIA Parakeet TDT (CC-BY-4.0), and `faster-whisper` / `CTranslate2` (MIT).

Licensed under **MIT** (`Copyright (c) 2026 Thiscloud`, retaining `Copyright (c) 2025 Mario Zechner`). See [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

---

<p align="center"><strong>Your GPUI desktop for Pi agents, without giving up terminal speed.</strong></p>
