# Thiscloud Mod Herdr

A native GPUI workspace mod pack for Herdr Desktop (`thiscloud-gentle-panel`, `thiscloud-sidebar`, and `thiscloud-tabs`) inspired by Gentle Shell and compatible with Gentle Shell Pi, vanilla Pi, Claude Code, and Codex. It adds a live subagent and background-job inspector, per-session MCP server toggles with cache-free reconnect, a searchable project and agent sidebar, a file tree and Git diff viewer, inline sticky notes, offline CPU voice dictation (`F8`), and 9 live-switchable GPUI themes — packaged with a zero-dependency installer for Linux, Windows, and macOS.

![Thiscloud Mod Herdr](preview.png)

## What you see

Three cooperating native GPUI mods designed to sit beside your terminals in Herdr Desktop:

- **Right dock & Activity Rail (`thiscloud-gentle-panel`, 384 px resizable)**: opens beside the terminal work area with quick icon switching across six panels:
  - **Agents & Jobs**: separates parallel subagents (`working`, `done`, token/cost metadata) from streaming background processes (`Jobs`) with live output tailing and pause/resume/cancel controls.
  - **MCP Servers**: switches between *This session* and *Global* catalogs, shows `Auto-codemode` state, toggles servers on/off live, and triggers a cache-free reconnect (`↻`) without restarting Herdr.
  - **Composer & Offline Voice (`F8`)**: multi-line prompt input with slash/file autocomplete, image/audio/video attachments with local transcription, history, live waveform animation, engine/language selector, and a local replacement dictionary powered by **Telegram TinyASR INT4** (`~90 MiB RAM`, `0 MB VRAM`, with optional Parakeet/Whisper fallback).
  - **Files & Git Changes**: language-icon file tree, working-tree status list, and line-by-line diff overlays.
  - **Inline Notes**: persistent post-it style cards scoped to a workspace or agent with Markdown export.
  - **Settings & 9 Live Themes**: live GPUI theme switcher (`rosefall-pink`, `gentle`, `gentle-light`, `clay`, `clay-light`, `studio`, `studio-light`, `gentleman-cute`, `gentleman-sexy`), typography controls, and stack update diagnostics.
- **Left sidebar (`thiscloud-sidebar`, 268 px)**: searchable spaces grouped by machine, git/attention indicators, live agent status list, and full context menus.
- **Tab strip (`thiscloud-tabs`)**: clean tab bar with a provider-agnostic new-agent menu and panel toggle state.

## How it behaves

- Leaves Herdr's built-in layouts and mods untouched; switching layouts via `ctrl-shift-l` or `herdr-app do layout.switch --name thiscloud-herdr` is reversible at any time.
- Tracks agent states (`working`, `blocked`, `done`, `idle`) live and publishes keyboard navigation order via `setAgentOrder(...)`.
- Guards every side effect in `init()` with `if (checking()) return;` so `herdr-app check` passes cleanly without mutating files, keybindings, or timers.
- Stores runtime attachments and temporary files strictly under `~/.config/herdr-app/data/thiscloud-composer-attachments` so Herdr's `mods/` hot-reload watcher is never triggered mid-session.
- Runs across Linux, Windows, and macOS, including remote SSH machines via `{ on: machine }`.

## Built from

- **Shipped mods (`mods/`)**:
  - `mods/thiscloud-gentle-panel/` (`mod.json`: `place: "right"`, `size: 384`; `core/`, `shell/`, `shared/ui/`, vertical-slice `features/`).
  - `mods/thiscloud-sidebar/` (`mod.json`: `place: "none"`; `domain/` + `ui/` + SVG icons).
  - `mods/thiscloud-tabs/` (`mod.json`: `place: "none"`; `domain/` + `ui/`).
- **Layout & live themes**:
  - Optional full-window layout in `presets/layouts/thiscloud-herdr.json` (mirrored at `herdr/layouts/thiscloud-herdr.json`, cloned from Herdr `main` v0.1.21 with `pane_gaps` options `off`/`4`/`8`/`12`).
  - 9 GPUI theme JSON presets in `presets/themes/*.json`.
- **Recommended 1-step installation (Linux, Windows, macOS)**:
  - Download the native binary and `SHA256SUMS.txt` from [GitHub Releases](https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/latest) (`windows-amd64.exe`, `linux-amd64`, `linux-arm64`, `darwin-arm64`), verify SHA-256, preview with `--dry-run`, and run it. It installs all 3 mods, 9 themes, layout, and optional Gentle Shell / Pi extensions without requiring Go or Node.js.
- **Manual agent installation (mods only into your current layout)**:
  - Copy `mods/thiscloud-gentle-panel/`, `mods/thiscloud-sidebar/`, and `mods/thiscloud-tabs/` into `~/.config/herdr-app/mods/` (plus `presets/themes/*.json` into `~/.config/herdr-app/themes/` and optionally `presets/layouts/thiscloud-herdr.json` into `~/.config/herdr-app/layouts/`). Never overwrite an existing custom layout with the same name.
  - Full documentation and agent skill live in [README.md](README.md), [README.en.md](README.en.md), and [skill/thiscloud-mod-herdr/SKILL.md](skill/thiscloud-mod-herdr/SKILL.md).

## Watch out

- **Subprocess execution (`exec`)**: `thiscloud-gentle-panel` runs `git` for file/diff views, `node` for helper scripts (`runtime/herdr-stack-updater.mjs`, `runtime/herdr-voice-bridge.mjs`), and local `hc` probes for workspace/provider status.
- **Filesystem access**: reads project files for Files/Changes, persists state and attachments under `~/.config/herdr-app/data/`, and discovers Gentle Shell / Pi directories dynamically via `~/.gentle-shell/config.json` and `PI_CODING_AGENT_DIR`.
- **Network access**: the binary installer checks `releases.herdr.dev` and GitHub Releases (`api.github.com` / `github.com`) for version checks; Settings update checks query upstream release metadata only when requested. Offline voice (`F8`) runs 100% locally on CPU after opt-in model download via `npm run setup:voice`.
- **No third-party binary mutation**: never modifies `herdr-app`, `herdr-core`, or `gentle-pi` binaries.

## Done when

Run these commands and confirm zero errors:

```bash
herdr-app check ~/.config/herdr-app/mods/thiscloud-gentle-panel
herdr-app check ~/.config/herdr-app/mods/thiscloud-sidebar
herdr-app check ~/.config/herdr-app/mods/thiscloud-tabs
herdr-app status
```

Confirm `"errors": []` in `herdr-app status`, verify the right Activity Rail opens Agents & Jobs, MCP Servers, Files/Changes, and Settings with live theme switching, and (if the full layout was installed) switch with `herdr-app do layout.switch --name thiscloud-herdr`.
