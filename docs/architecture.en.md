# Thiscloud Mod Herdr Architecture

[Home](../README.en.md) · [Documentation](README.en.md) · [Español](architecture.md)

This document explains how the repository is organized under **Clean + Screaming Architecture**, how new features scale organically without monolith bloat, and how the native installer, Herdr Desktop, Pi/Gentle Shell extensions, and offline voice runtime communicate without mutating third-party binaries.

## 1. Clean + Screaming Folder Architecture

```text
Thiscloud Mod Herdr/
├── installer/                     # Cross-platform Go binary installer (Linux / Windows / macOS)
├── mods/                          # Only the 3 active Herdr mods (QuickJS ESM)
│   ├── thiscloud-gentle-panel/
│   │   ├── main.js                # Panel, composer, and modal shell wiring
│   │   ├── core/                  # Shared core: feed, actions, matcher, geometry, feature-registry, types
│   │   ├── shared/ui/             # Shared UI primitives and official brand icons model
│   │   ├── shell/                 # Activity Rail and quick menu
│   │   ├── icons/                 # Official SVG/PNG artwork (brands/, mascot/, ui/)
│   │   └── features/              # 13 self-contained vertical slices
│   │       ├── agents/            # Agents card + thread inspector
│   │       ├── changes/           # Git changes card + diff parser + Diff Inspector
│   │       ├── composer/          # Composer, autocomplete, attachments, history, mascot, effort, permissions
│   │       ├── files/             # Files explorer + file ops + File Viewer
│   │       ├── integrations/      # Provider-agnostic Integrations card
│   │       ├── jobs/              # Live streaming Jobs card + Inspector + PGID controls
│   │       ├── mcp/               # Per-session/global MCP card + cache-free reconnect + Inspector
│   │       ├── providers/         # Providers, CLI Bridges, Model Picker, and Profiles
│   │       ├── sessions/          # Session history browser and switcher
│   │       ├── settings/          # Settings, 9 live themes, typography, stack updates, and Changelog
│   │       ├── stats/             # Telemetry stats, plan limits, and Usage modal
│   │       ├── todos/             # Live task checklist card
│   │       └── voice/             # Offline F8 voice, waveforms, replacements, and transcription
│   ├── thiscloud-sidebar/         # domain/ + ui/ + icons/
│   └── thiscloud-tabs/            # domain/ + ui/ + SVGs
├── extensions/                    # Pi / Gentle Shell extensions (tui-sync, mcp, jobs, transcribe, voice, tinyasr)
├── runtime/                       # Node runtime helpers deployed alongside the installed mod
├── presets/                       # Declarative Herdr layouts/ and themes/
├── tests/                         # Full offline test suite mirroring every layer (mods/, extensions/, runtime/, repo/)
├── tools/                         # Dev, CI, release build, and doc-link verification scripts
├── release/                       # Built binaries (gitignored) + release download README
├── skill/thiscloud-mod-herdr/     # Portable agent skill
└── docs/                          # Bilingual docs + module guides + live Xvfb screenshots
```

## 2. Organic Modular Growth Invariants

Every feature follows 4 mechanical rules enforced in CI by [`tests/repo/architecture.test.mjs`](../tests/repo/architecture.test.mjs):

1. **Strict unidirectional dependencies**: pure `*-model.js` modules inside `mods/` **never** import `*-view.js` or the `"herdr"` runtime. Domain logic runs offline in Node in milliseconds.
2. **Declarative feature registry (`core/feature-registry.js`)**: every directory under `features/` matches an entry in `PANEL_FEATURES` 1:1 (`id`, `dir`, `kind`, `summary`).
3. **Provider-agnostic port contracts**: AI bridges (`claude-bridge`, `codex`, `agy-cli`, OpenAI, etc.) and extensions talk through versioned JSON contracts (`gentle-shell.desktop-feed/v1`, `thiscloud.bridge-feed/v1`, `thiscloud.jobs-state/v1`, `thiscloud.mcp-state/v1`).
4. **Automated hygiene guards**: CI fails if empty mod directories, OS junk (`.directory`, `.DS_Store`), duplicate `gpui-kit.d.ts`, or broken local Markdown links appear.

## 3. Component & Data-Flow Overview

```mermaid
%%{init: {"theme": "base", "themeVariables": {"fontFamily": "ui-sans-serif, system-ui, sans-serif", "lineColor": "#6e7781", "textColor": "#1f2328", "edgeLabelBackground": "#ffffff"}}}%%
flowchart TB
  subgraph INSTALL["Native Go Installer (Linux / Windows / macOS)"]
    BIN["Installer binary"]
    HERDR_REL["releases.herdr.dev"]
  end

  subgraph HERDR["Herdr Desktop (~/.config/herdr-app)"]
    SIDEBAR["thiscloud-sidebar"]
    TABS["thiscloud-tabs"]
    PANEL["thiscloud-gentle-panel"]
    VDATA["data/thiscloud-herdr-voice"]
  end

  subgraph AGENTS["Discovered Agent Homes (~/.gentle-shell/* or ~/.pi/agent)"]
    SYNC["thiscloud-herdr-tui-sync.js"]
    MCP["thiscloud-herdr-mcp.js"]
    JOBS["thiscloud-herdr-jobs.js"]
    TRANS["thiscloud-herdr-transcribe"]
  end

  subgraph IPC["Local Disk Contracts (0600)"]
    FEED["desktop-feed/v1"]
    BRIDGE["bridge-feed/v1"]
    JSTATE["jobs-state/v1 and mcp-state/v1"]
    OUTBOX["desktop/actions"]
  end

  subgraph VOICE["Offline Voice & Local Transcription (~/.gentle-shell/voice-tinyasr)"]
    TINYASR["thiscloud-tinyasr (Rust INT4 · ~90 MiB · 0 VRAM)"]
    VFALLBACK["Fallback: Parakeet CPU / faster-whisper"]
  end

  BIN -.->|checks or upgrades| HERDR_REL
  BIN -->|installs mods and presets| HERDR
  BIN -->|installs extensions| AGENTS

  TABS --> FEED
  SIDEBAR --> FEED
  PANEL <--> FEED
  PANEL <--> BRIDGE
  PANEL <--> JSTATE
  PANEL --> OUTBOX
  OUTBOX --> SYNC
  OUTBOX --> JOBS
  SYNC <--> FEED
  MCP <--> JSTATE
  JOBS <--> JSTATE
  PANEL <--> VDATA
  VDATA -->|F8 streaming| TINYASR
  VDATA -.->|fallback| VFALLBACK
  PANEL --> TRANS
  TRANS -->|attachments| TINYASR
  TRANS -.->|fallback| VFALLBACK

  classDef client fill:#9ec5fe,stroke:#2f6fcb,color:#0b1f3a
  classDef service fill:#cbb8f5,stroke:#6f42c1,color:#24103f
  classDef data fill:#8fd6c4,stroke:#1a7f64,color:#06261f
  classDef provider fill:#ffd88a,stroke:#b7791f,color:#3a2600

  class BIN,SIDEBAR,TABS,PANEL client
  class SYNC,MCP,JOBS,TRANS,VDATA,TINYASR service
  class FEED,BRIDGE,JSTATE,OUTBOX data
  class HERDR_REL,VFALLBACK provider
```

## 4. Dual Runtime Support: Gentle Shell Pi vs Vanilla Pi

| Layer | Under Gentle Shell Pi | Under Vanilla Pi (`~/.pi/agent`) |
| --- | --- | --- |
| **Session feed** | Published by `gentle-desktop-feed`; fallback in `thiscloud-herdr-tui-sync.js` stays dormant. | `thiscloud-herdr-tui-sync.js` writes atomic `0600` `gentle-shell.desktop-feed/v1` snapshots and cleans up on exit. |
| **Composer dispatch** | `desktop/actions/` queue (`send_prompt`, `abort`, `set_model`, `set_thinking`, `submit_command`). | Same contract handled by `thiscloud-herdr-tui-sync.js`. |
| **Live Jobs** | `thiscloud-herdr-jobs.js` binds jobs to Linux `PGID` (`SIGSTOP`/`SIGCONT`/cancel + agent steering notice). | Same jobs contract + `TinyASR INT4` / `faster-whisper` transcription controls. |
| **Providers & bridges** | Resolves `ModelRuntime`, `auth.json`, and optional CLI bridges agnostically. | `features/providers/providers-helper.mjs` resolves standalone `@earendil-works/pi-coding-agent`. |
| **Gentle-specific modals** | `Profiles`, `Review mode`, and `Updates` active. | Degrade cleanly with clear guidance when `gentle-shell` or `gentle-ai` is absent. |

## 5. Herdr / GPUI / QuickJS Technical Invariants

- **Zero third-party mutation**: never alters `herdr-app`, `herdr-core`, `gentle-pi`, or `pi` binaries/packages.
- **Voice memory isolation**: on Linux with `systemd --user`, voice and transcription workers (`thiscloud-tinyasr` attachment jobs, `voice_server.py`, and `faster-whisper`) run under `pi-voice.slice` outside Herdr's cgroup; in `F8` dictation, `thiscloud-tinyasr` releases memory on stop (`0 MB` retained idle).
- **Deterministic `checking()` guard**: every view guards side effects in `init()` so `herdr-app check` runs cleanly.
- **Zero temp files inside `mods/`**: attachments, caches, and voice runtime live under `~/.config/herdr-app/data/`.
- **No `setTimeout` in QuickJS**: timers strictly use `cx.timer.after` / `cx.timer.every`.
- **Descendant `key_context` (`>`)**: dynamic contexts prevent hijacking unrelated workspace inputs.
- **Zoom-aware popup clamping**: `core/overlay-geometry.js` clamps and flips context menus/popovers inside the live window viewport.
