<p align="center">
  <img src="docs/assets/brand/thiscloud-mod-herdr-hero.png" width="100%" alt="Thiscloud Mod Herdr hero banner featuring the official Thiscloud robot mascot over a luminous horizon with terminal, microphone, and MCP icons.">
</p>

# Thiscloud Mod Herdr

> **Your native visual GPUI desktop for AI assistants in Herdr: one-step cross-platform install, provider-agnostic, ready in minutes.**

Open-source extension for [Herdr Desktop](https://herdr.dev) inspired by [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell) and compatible with both **Gentle Shell Pi** and **vanilla Pi**. It turns your AI coding terminal into a clean visual workspace with a smart project sidebar, a multi-line composer with offline voice dictation (`F8`), live subagents & streaming background jobs, file explorer, Git diffs, per-session MCP controls, and 9 live themes — **without modifying any third-party binaries**.

[Getting Started](docs/getting-started.en.md) · [Install](#one-step-install) · [AI Agent Prompt](#use-it-from-an-ai-agent-copy--paste) · [Modules](#module-by-module-overview) · [Architecture](docs/architecture.en.md) · [Documentation](docs/README.en.md) · [Español](README.md) | [English](README.en.md)

<p align="center">
  <a href="https://github.com/mdesantis1984/thiscloud-mod-herdr/actions/workflows/ci-push.yml"><img alt="CI" src="https://github.com/mdesantis1984/thiscloud-mod-herdr/actions/workflows/ci-push.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-334155"></a>
  <img alt="Linux Windows macOS" src="https://img.shields.io/badge/installer-Linux_%7C_Windows_%7C_macOS-2496ED">
  <a href="https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/tag/v0.13.0"><img alt="Release v0.13.0" src="https://img.shields.io/badge/release-v0.13.0-455a64"></a>
  <a href="https://github.com/mdesantis1984/thiscloud-mod-herdr/releases"><img alt="GitHub total downloads" src="https://img.shields.io/github/downloads/mdesantis1984/thiscloud-mod-herdr/total?color=2e7d32&label=downloads"></a>
  <a href="https://github.com/mdesantis1984/thiscloud-mod-herdr/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/mdesantis1984/thiscloud-mod-herdr?style=social"></a>
</p>
<p align="center">
  <a href="https://herdr.dev/layouts"><img alt="Herdr Gallery Layout" src="https://img.shields.io/badge/Herdr_Gallery-herdr--layout-0f766e"></a>
  <img alt="Gentle Shell and vanilla Pi" src="https://img.shields.io/badge/runtime-Gentle_Shell_%2B_vanilla_Pi-6a1b9a">
  <img alt="9 live themes" src="https://img.shields.io/badge/live_themes-9_GPUI_presets-6a1b9a">
  <img alt="Offline voice" src="https://img.shields.io/badge/offline_voice-TinyASR_INT4_%7C_~90MB_RAM_%7C_0MB_VRAM-6a1b9a">
</p>

> Finding **Thiscloud Mod Herdr** useful? Star ⭐ the repo on GitHub so more Herdr users can discover it, or install it directly via our [Herdr Gallery recipe](herdr/RECIPE.md).

**New to terminal AI assistants?** Start with our plain-language [Getting Started guide](docs/getting-started.en.md).

---

## One-step install

### Option 1 — Cross-platform native binary installer (recommended, zero dependencies)

No Node.js or Go required. Download the binary for your OS from [GitHub Releases (`v0.13.0`)](https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/latest):

| Operating System | Official Binary |
| --- | --- |
| **Windows (64-bit)** | `thiscloud-mod-herdr-installer-windows-amd64.exe` |
| **Linux (x64)** | `thiscloud-mod-herdr-installer-linux-amd64` |
| **Linux (ARM64)** | `thiscloud-mod-herdr-installer-linux-arm64` |
| **macOS (Apple Silicon)** | `thiscloud-mod-herdr-installer-darwin-arm64` |

**What it does automatically:**
1. Checks whether **Herdr Desktop** is installed and compares its version against official `releases.herdr.dev`.
2. Installs or upgrades Herdr via its official installer only when missing or outdated (skips cleanly if already up to date).
3. Installs **Thiscloud Mod Herdr** (layout, 9 live themes, all 3 mods, and multi-home Pi/Gentle Shell extensions) and sets `thiscloud-herdr` as the default layout.

```bash
# Linux / macOS
chmod +x ./thiscloud-mod-herdr-installer-*
./thiscloud-mod-herdr-installer-*
```

```powershell
# Windows (PowerShell)
.\thiscloud-mod-herdr-installer-windows-amd64.exe
```

> Verify integrity against `SHA256SUMS.txt` from the same release. Add `--dry-run` to preview every step without writing anything.

---

## Use it from an AI agent (copy & paste)

If you use **Antigravity, Claude Code, Codex, Gentle Shell, or Cursor**, let your AI agent install and verify everything for you.

Optionally link the bundled skill from a local clone:

```bash
mkdir -p ~/.claude/skills && ln -s "$PWD/skill/thiscloud-mod-herdr" ~/.claude/skills/thiscloud-mod-herdr   # Claude Code
mkdir -p ~/.codex/skills  && ln -s "$PWD/skill/thiscloud-mod-herdr" ~/.codex/skills/thiscloud-mod-herdr    # Codex CLI
mkdir -p ~/.agents/skills && ln -s "$PWD/skill/thiscloud-mod-herdr" ~/.agents/skills/thiscloud-mod-herdr   # Antigravity / Gentle Shell / others
```

*(For other agents, copy `skill/thiscloud-mod-herdr/` into their skills or instructions folder.)*

Then **copy and paste this single prompt** into your AI agent:

```text
Use the official Thiscloud Mod Herdr skill from https://github.com/mdesantis1984/thiscloud-mod-herdr (skill/thiscloud-mod-herdr/SKILL.md) to install and verify Thiscloud Mod Herdr on my machine. Download the native installer binary matching my OS along with SHA256SUMS.txt from the latest official release, verify the SHA-256 checksum, run --dry-run first, and then install it with the thiscloud-herdr layout set as default (letting the installer check or upgrade Herdr Desktop automatically if needed). Ask me before running optional offline voice setup (setup:voice). Finish by running herdr-app check on all 3 mods and herdr-app status to confirm "errors": []. Never mutate third-party binaries, never print or expose credentials, and report every verification result.
```

---

## Live screenshots

> Every screenshot below was captured live in an isolated Herdr (`Xvfb`) sandbox on a synthetic demo workspace (`demo-app`) with zero personal data.

### Complete workspace (`Rosefall Pink`)

<p align="center">
  <img src="docs/assets/screenshots/workspace-overview.png" width="100%" alt="Main view of Thiscloud Mod Herdr in Rosefall Pink showing the left project sidebar, center terminal, Files explorer, and right Activity Rail.">
</p>

### Key screens

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/agents-and-jobs.png" width="100%" alt="Live Agents and Jobs panel">
      <br><strong>Agents & Live Jobs</strong><br>
      Tracks real parallel subagents separately from plain tool calls and streams long-running background jobs with pause, resume, and cancel controls.
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/files-and-changes.png" width="100%" alt="Git Changes panel">
      <br><strong>Files & Git Changes</strong><br>
      Inspect modified files, floating line-by-line diffs, and full context menus that automatically clamp inside your window.
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/mcp-and-integrations.png" width="100%" alt="Per-session MCP Servers panel">
      <br><strong>Per-session & Global MCP Servers</strong><br>
      Toggle MCP servers on the fly and reconnect cache-free in one click (<code>↻</code>) after rotating keys — no restart needed.
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/integrations-modules.png" width="100%" alt="Integrations card with official brand icons">
      <br><strong>Provider-agnostic Integrations</strong><br>
      Official brand icons for every tool plus a one-click sign-in button whenever a bridge or provider needs authentication.
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/live-themes-settings.png" width="100%" alt="Live Themes settings">
      <br><strong>9 Live Themes & Typography</strong><br>
      Switch between 9 dark and light presets instantaneously, customize the accent color, and tune fonts with the interactive Reading Desk.
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/voice-waveforms.png" width="100%" alt="Offline voice dictation and replacement dictionary">
      <br><strong>Offline Voice (<code>F8</code>) & Dictionary</strong><br>
      Dictate up to 15 minutes completely offline with <code>Telegram TinyASR INT4</code> (<code>~90 MiB</code> RAM, <code>0 MB</code> VRAM, Parakeet/Whisper fallback), animated waveforms, engine/language selector, and a live replacements dictionary.
    </td>
  </tr>
</table>

---

## Module-by-module overview

| Module | What it does | Guide |
| --- | --- | --- |
| **Workspace & Sidebar** | Active projects on top, collapsible inactive spaces, instant search, multi-home `+` menu, and right-click menus. | [Guide](docs/modules/workspace-and-sidebar.md) |
| **Composer & Offline Voice (`F8`)** | Multi-line composer, per-tab drafts, `/`/`@`/`!` autocomplete, attachments, offline dictation, and local transcription. | [Guide](docs/modules/composer-and-voice.md) |
| **Agents & Live Jobs** | Subagents vs tool calls, floating thread inspector, and streaming background jobs with pause/resume/cancel + agent notice. | [Guide](docs/modules/agents-and-jobs.md) |
| **Files & Git Changes** | File explorer, unclipped context menus, floating viewer, Git changes tree, and Diff Inspector. | [Guide](docs/modules/files-and-changes.md) |
| **MCP, Integrations & Providers** | Per-session/global MCP toggles, cache-free reconnect, official brand icons, and provider-agnostic bridge login. | [Guide](docs/modules/mcp-and-integrations.md) |
| **Settings, Themes & Updates** | 9 live themes, live typography & Reading Desk, profiles, stack updates with persistent dismiss, and Changelog with latest log. | [Guide](docs/modules/settings-models-and-updates.md) |

---

## Clean Architecture & repository layout

```mermaid
%%{init: {"theme": "base", "themeVariables": {"fontFamily": "ui-sans-serif, system-ui, sans-serif", "lineColor": "#6e7781", "textColor": "#1f2328", "edgeLabelBackground": "#ffffff"}}}%%
flowchart LR
  INST["Go Installer"] --> HERDR["Herdr Desktop"]
  HERDR --> MODS["3 GPUI Mods"]
  MODS <--> IPC["Local 0600 Contracts"]
  IPC <--> EXT["Pi / Gentle Shell Extensions"]
  MODS --> VOICE["TinyASR INT4 (F8 + attachments)"]
  VOICE -.->|fallback| LEGACY["Parakeet / Whisper"]

  classDef client fill:#9ec5fe,stroke:#2f6fcb,color:#0b1f3a
  classDef service fill:#cbb8f5,stroke:#6f42c1,color:#24103f
  classDef data fill:#8fd6c4,stroke:#1a7f64,color:#06261f
  classDef fallback fill:#ffd88a,stroke:#b7791f,color:#3a2600

  class INST,HERDR,MODS client
  class IPC data
  class EXT,VOICE service
  class LEGACY fallback
```

| Folder | Responsibility |
| --- | --- |
| [`installer/`](installer/) | Cross-platform Go binary installer (Linux, Windows, macOS) with official Herdr check/upgrade. |
| [`mods/`](mods/) | The 3 Herdr mods (`thiscloud-gentle-panel` with `core/`, `shared/`, `shell/`, `features/`; `thiscloud-sidebar` & `thiscloud-tabs` with `domain/` + `ui/`). |
| [`extensions/`](extensions/) | Extensions for Gentle Shell and vanilla Pi (`tui-sync`, `mcp`, `jobs`, `transcribe`, `voice`, `tinyasr`). |
| [`runtime/`](runtime/) | Node runtime helpers deployed into the installed mod (`bootstrap`, `herdr-stack-updater`, `herdr-voice-bridge`, `setup-voice`). |
| [`presets/`](presets/) | Declarative `thiscloud-herdr.json` layout and 9 live JSON themes. |
| [`tests/`](tests/) | Offline test suite mirroring every layer (`mods/`, `extensions/`, `runtime/`, `repo/` including architectural guards). |
| [`tools/`](tools/) | Local install (`install.mjs`), release cross-compilation (`build-release.mjs`), and CI/doc checks. |
| [`skill/thiscloud-mod-herdr/`](skill/thiscloud-mod-herdr/SKILL.md) | Portable agent skill for automated installation and troubleshooting. |
| [`docs/`](docs/README.en.md) | Beginner guide, module guides, Clean Architecture reference, and live screenshots. |

---

## Install from source (developers)

Requires **Node.js >= 22** (and **Go >= 1.22** to build release binaries):

```bash
git clone https://github.com/mdesantis1984/thiscloud-mod-herdr.git
cd thiscloud-mod-herdr
npm run check          # Runs full test suite + architectural guards + Markdown link validation
npm run install:herdr  # Installs into ~/.config/herdr-app and all discovered Pi/Gentle Shell homes
npm run setup:voice    # Optional: builds & installs Telegram TinyASR INT4 (~45 MB, F8 + attachments)
npm run build:release  # Optional: builds binaries into release/{linux,windows,mac}/ + SHA256SUMS.txt
```

Cleanly reversible uninstall: `node tools/install.mjs --uninstall`.

## Project status (`v0.13.0`)

| Dimension | Status |
| --- | --- |
| **Implemented** | Native Rust **Telegram TinyASR INT4** engine (~45 MB on disk, ~90 MiB peak RAM, `0 MB` VRAM, `0 MB` idle) for live `F8` dictation and `📎` attachment transcription with engine/language selector and Parakeet/Whisper fallback, cross-platform Go binary installer, native Windows/Linux/macOS execution without `sh` or external `sqlite3`, full remote hosts parity over Herdr `{ on: machine }`, customizable Composer layout & `Ctrl+V` paste, Clean Architecture vertical-slice layout with TDD guards, subagents vs tool calls separation, auto-clamped context menus, live streaming Jobs with PGID control, cache-free MCP reconnect, and provider-agnostic integrations. |
| **Verified** | `npm run check` (`349` offline tests + AST `no-undef` & Windows multiplatform guards + `docs:check`), `cargo test` (`thiscloud-tinyasr`), `go test ./...`, multi-scenario matrix on Linux sandbox, real Windows 11 (WinBoat) and macOS Apple Silicon (`macos-15`), `herdr-app check` on all 3 mods, independent verifications, and LabSecurity gate. |
| **License & Credits** | [MIT License](LICENSE) (and Apache-2.0 for `extensions/thiscloud-tinyasr/`). Based on [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell), built for [Herdr](https://herdr.dev) (Apache-2.0), and powered for offline voice by [Telegram TinyASR](https://github.com/dkaraush/tinyasr) (Apache-2.0, with [Silero VAD](https://github.com/snakers4/silero-vad) MIT and [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) CC BY 3.0). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [CHANGELOG.md](CHANGELOG.md). |
