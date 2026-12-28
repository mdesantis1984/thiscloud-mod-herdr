# Thiscloud Mod Herdr

A native GPUI desktop workspace for running AI coding agents in Herdr, inspired by Gentle Shell and compatible with Gentle Shell Pi, vanilla Pi, Claude Code, and Codex. It combines a searchable project sidebar, a multi-line composer with offline CPU voice dictation (`F8`), live subagent & background job tracking, a file tree and Git diff inspector, per-session MCP server controls, inline sticky notes, and 9 live themes — packaged with a zero-dependency installer for Linux, Windows, and macOS.

![Thiscloud Mod Herdr workspace overview in Rosefall Pink theme](preview.png)

## Installation

### Recommended — Official cross-platform binary installer (Linux, Windows, macOS)

When asked to add this layout, prefer the official self-contained installer from [GitHub Releases](https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/latest). It requires no Go or Node.js, checks Herdr Desktop version compatibility, installs the layout, all 9 GPUI themes, all 3 mods (`thiscloud-gentle-panel`, `thiscloud-sidebar`, `thiscloud-tabs`), and optional Gentle Shell / Pi runtime extensions without mutating third-party binaries:

1. Download the matching binary and `SHA256SUMS.txt` from `https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/latest`:
   - Windows (x64): `thiscloud-mod-herdr-installer-windows-amd64.exe`
   - Linux (x64): `thiscloud-mod-herdr-installer-linux-amd64`
   - Linux (ARM64): `thiscloud-mod-herdr-installer-linux-arm64`
   - macOS (Apple Silicon): `thiscloud-mod-herdr-installer-darwin-arm64`
2. Verify the SHA-256 digest against `SHA256SUMS.txt`.
3. Preview changes safely with `--dry-run`, confirm with the user, then run the installer.
4. For optional offline `F8` voice dictation (Parakeet CPU, 0 MB VRAM), ask the user before running `npm run setup:voice`.

### Manual agent installation (layout + mods + themes only)

If the user prefers manual file placement into `~/.config/herdr-app/` from this repository (without running the binary installer):

1. Copy `layouts/thiscloud-herdr.json` (identical to `../presets/layouts/thiscloud-herdr.json`) into `~/.config/herdr-app/layouts/thiscloud-herdr.json`.
2. Copy all 9 theme files from `../presets/themes/*.json` into `~/.config/herdr-app/themes/`.
3. Copy the three mod folders from `../mods/` into `~/.config/herdr-app/mods/`:
   - `thiscloud-gentle-panel`
   - `thiscloud-sidebar`
   - `thiscloud-tabs`
4. Keep the user's existing layouts intact; never overwrite another custom layout with the same name.
5. Verify every mod and switch layouts (see **Done when**).

Full repository documentation (Español & English) and agent installation skill live in the [main README](../README.md) and [`skill/thiscloud-mod-herdr/SKILL.md`](../skill/thiscloud-mod-herdr/SKILL.md).

## What you see

Built on Herdr's sheet architecture (`main` v0.1.21 baseline) with optional pane gaps (`off`, `4`, `8`, `12` px) and 9 live switchable GPUI themes (`rosefall-pink`, `gentle`, `gentle-light`, `clay`, `clay-light`, `studio`, `studio-light`, `gentleman-cute`, `gentleman-sexy`):

- **Left sidebar (`thiscloud-sidebar`)**: searchable project list grouped by workspace/machine, git/attention indicators, live agent status list, and quick context menus.
- **Center workspace (`thiscloud-tabs` + live terminals)**: clean tab strip with a provider-agnostic new-agent menu, split panes with headers, and full terminal focus.
- **Right dock & Activity Rail (`thiscloud-gentle-panel`)**: resizable `384 px` panel with quick module switching across:
  - **Composer & Voice**: multi-line prompt input with slash/file autocomplete, image attachments, history, and optional offline `F8` voice waveform dictation.
  - **Agents & Jobs**: separates parallel subagents from tool calls and streams long-running background process output with pause/resume/cancel controls.
  - **Files & Git Changes**: language-icon file tree, Git status list, and line-by-line diff inspector in floating overlays.
  - **MCP & Integrations**: toggle MCP servers globally or per session, force cache-free reconnect (`↻`), and see provider auth status with official brand icons.
  - **Inline Notes**: persistent post-it style cards scoped to a workspace or agent with Markdown export.
  - **Settings, Models & Live Themes**: switch any of the 9 GPUI themes live and inspect stack versions without restarting Herdr.

## How it behaves

- Leaves Herdr's built-in layouts untouched; users can switch freely via `ctrl-shift-l` or `herdr-app do layout.switch --name thiscloud-herdr`.
- Keeps all runtime temporary files (composer attachments, thumbnails) under `~/.config/herdr-app/data/thiscloud-composer-attachments` so Herdr's `mods/` hot-reload watcher is never triggered unexpectedly.
- Protects every side effect in mod `init()` with `if (checking()) return;` so `herdr-app check` runs clean with zero mutations.
- Works across Linux, Windows, and macOS, including remote SSH machines (`{ on: machine }`).

## Watch out

- **Subprocess execution (`exec`)**: `thiscloud-gentle-panel` invokes `git` for repository diffs/status, `node` for helper scripts (`runtime/herdr-stack-updater.mjs`, `runtime/herdr-voice-bridge.mjs`), and local CLI probes (`herdr-core` / `hc`) to read workspace and provider status.
- **Filesystem access**: reads project files for the Files/Changes views, reads/writes panel state and attachments under `~/.config/herdr-app/data/`, and discovers Gentle Shell / Pi configuration directories dynamically via `~/.gentle-shell/config.json` and `PI_CODING_AGENT_DIR`.
- **Network access**: the binary installer checks `releases.herdr.dev` and GitHub Releases (`api.github.com` / `github.com`) for version comparison; optional stack update checks in Settings query upstream release metadata only when invoked. Offline voice dictation (`F8`) runs 100% locally on CPU once models are downloaded via `setup:voice`.
- **No third-party binary mutation**: neither the mods nor the installer alter `herdr-app`, `herdr-core`, or `gentle-pi` binaries.

## Done when

Run these checks and confirm zero errors:

```bash
herdr-app check ~/.config/herdr-app/mods/thiscloud-gentle-panel
herdr-app check ~/.config/herdr-app/mods/thiscloud-sidebar
herdr-app check ~/.config/herdr-app/mods/thiscloud-tabs
herdr-app status
```

Confirm `"errors": []` in `herdr-app status`, then switch to the layout (`herdr-app do layout.switch --name thiscloud-herdr`) and verify the sidebar, tab strip, right Activity Rail, and live theme selector render cleanly.
