# Thiscloud Mod Herdr

A complete GPUI desktop workspace layout for running AI coding agents in Herdr, inspired by Gentle Shell and compatible with Gentle Shell Pi, vanilla Pi, Claude Code, and Codex. It combines a searchable project and agent sidebar, a provider-agnostic tab bar, a live subagent and background-job inspector, per-session MCP server toggles, a file tree and Git diff viewer, inline sticky notes, offline CPU voice dictation (`F8`), and 9 live themes — packaged with a zero-dependency cross-platform installer for Linux, Windows, and macOS.

![Thiscloud Mod Herdr](preview.png)

## What you see

Built on Herdr's sheet architecture (`main` v0.1.21 baseline) with optional `pane_gaps` (`off`, `4`, `8`, `12` px) and 9 live-switchable GPUI themes (`rosefall-pink`, `gentle`, `gentle-light`, `clay`, `clay-light`, `studio`, `studio-light`, `gentleman-cute`, `gentleman-sexy`):

- **Left sidebar (`thiscloud-sidebar`, 268 px)**: searchable project spaces grouped by machine, git/attention marks, live agent list, and full context menus.
- **Center workspace (`thiscloud-tabs` + live terminals)**: tab strip with a provider-agnostic new-agent menu, split panes with headers, and full terminal focus.
- **Right dock & Activity Rail (`thiscloud-gentle-panel`, 384 px resizable)**: quick module switching across:
  - **Agents & Jobs**: separates parallel subagents from long-running background jobs with live streaming output and pause/resume/cancel controls.
  - **MCP Servers**: toggle MCP servers per session or globally, view `Auto-codemode`, and reconnect cache-free (`↻`) without restarting Herdr.
  - **Composer & Offline Voice (`F8`)**: multi-line prompt composer with slash/file autocomplete, image/audio/video attachments with local transcription, history, live waveform bar, engine/language selector, and **Telegram TinyASR INT4** offline dictation (`~90 MiB RAM`, `0 MB VRAM`, with optional Parakeet/Whisper fallback).
  - **Files & Git Changes**: language-icon file tree, Git status list, and line-by-line diff inspector overlays.
  - **Inline Notes**: persistent post-it cards scoped to a space or agent with Markdown export.
  - **Settings & Live Themes**: switch any of the 9 GPUI themes live and inspect stack versions.

## How it behaves

- Keeps Herdr's built-in layouts untouched; switch freely via `ctrl-shift-l` or `herdr-app do layout.switch --name thiscloud-herdr`.
- Keeps runtime temporary files (composer attachments, thumbnails) under `~/.config/herdr-app/data/thiscloud-composer-attachments` so Herdr's `mods/` hot-reload watcher is never triggered unexpectedly.
- Guards every side effect in mod `init()` with `if (checking()) return;` so `herdr-app check` runs cleanly with zero mutations.
- Works across Linux, Windows, and macOS, including remote SSH machines (`{ on: machine }`).

## Built from

- **Layout file**: `layouts/thiscloud-herdr.json` (1:1 mirror of `../presets/layouts/thiscloud-herdr.json`, cloned from `main` v0.1.21, referencing `thiscloud-sidebar`, `thiscloud-tabs`, and `thiscloud-gentle-panel`).
- **Mods & themes**:
  - Three mods in `../mods/`: `thiscloud-gentle-panel`, `thiscloud-sidebar`, and `thiscloud-tabs`.
  - Nine theme presets in `../presets/themes/*.json`.
- **Recommended 1-step installation (Linux, Windows, macOS)**:
  - Download the matching self-contained binary and `SHA256SUMS.txt` from [GitHub Releases](https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/latest) (`windows-amd64.exe`, `linux-amd64`, `linux-arm64`, `darwin-arm64`), verify the SHA-256 digest, preview with `--dry-run`, and execute it. No Go or Node.js required.
- **Manual agent installation (layout + mods + themes)**:
  - Copy `layouts/thiscloud-herdr.json` into `~/.config/herdr-app/layouts/thiscloud-herdr.json`.
  - Copy `../presets/themes/*.json` into `~/.config/herdr-app/themes/`.
  - Copy `../mods/{thiscloud-gentle-panel,thiscloud-sidebar,thiscloud-tabs}` into `~/.config/herdr-app/mods/`.
  - Full documentation and agent skill live in [../README.md](../README.md) and [../skill/thiscloud-mod-herdr/SKILL.md](../skill/thiscloud-mod-herdr/SKILL.md).

## Watch out

- **Subprocess execution (`exec`)**: `thiscloud-gentle-panel` invokes `git` for repository status/diffs, `node` for helper scripts (`runtime/herdr-stack-updater.mjs`, `runtime/herdr-voice-bridge.mjs`), and local `hc` probes for workspace/provider status.
- **Filesystem access**: reads project files for Files/Changes, persists panel state and attachments under `~/.config/herdr-app/data/`, and discovers Gentle Shell / Pi homes dynamically via `~/.gentle-shell/config.json` and `PI_CODING_AGENT_DIR`.
- **Network access**: the installer checks `releases.herdr.dev` and GitHub Releases (`api.github.com` / `github.com`) for version comparison; Settings update checks query upstream metadata only when invoked. Offline voice dictation (`F8`) runs locally on CPU after optional `npm run setup:voice`.
- **No third-party binary mutation**: never alters `herdr-app`, `herdr-core`, or `gentle-pi` binaries.

## Done when

Run these checks and confirm zero errors:

```bash
herdr-app check ~/.config/herdr-app/mods/thiscloud-gentle-panel
herdr-app check ~/.config/herdr-app/mods/thiscloud-sidebar
herdr-app check ~/.config/herdr-app/mods/thiscloud-tabs
herdr-app status
```

Confirm `"errors": []` in `herdr-app status`, then run `herdr-app do layout.switch --name thiscloud-herdr` and verify the sidebar, tab bar, Activity Rail panels, and live theme selector render cleanly.
