---
name: thiscloud-mod-herdr
description: Install, upgrade, verify, configure offline voice, and troubleshoot Thiscloud Mod Herdr on Herdr Desktop (Linux, Windows, macOS) using the native cross-platform installer or source checkout without mutating upstream binaries.
---

# Thiscloud Mod Herdr — Portable Agent Skill

Use this skill whenever a user asks to install, update, verify, configure voice for, or troubleshoot **Thiscloud Mod Herdr** on Linux, Windows, or macOS.

## Hard rules

1. **Never mutate third-party binaries or packages** (`herdr-app`, `herdr-core`, `gentle-pi`, `pi`, `pi-bridge-cli-agy`). Only run the official installer binary (`thiscloud-mod-herdr-installer-*`) or repository tools (`tools/install.mjs`, `runtime/setup-voice.mjs`).
2. **Never write runtime or temporary files inside `~/.config/herdr-app/mods/`** (or `%APPDATA%\herdr-app\mods\` on Windows). Herdr watches `mods/` for hot-reload; runtime data belongs under `data/`.
3. **Never interrupt active (`working`) Pi/Gentle Shell sessions** when reloading extensions. Only send `/reload` to `idle` or `done` sessions.
4. **Never copy, print, or read secrets from `auth.json` for CLI bridges**. Official bridges use their own CLI sign-in flows (`agy login`, `claude auth`, `codex`, etc.).
5. **Stay inside scope**: only touch the installer download folder, Herdr's config directory, discovered Pi/Gentle Shell agent directories, and your agent's skills directory.

## Recommended install path (native binary — zero Node.js required)

The native installer automatically checks whether **Herdr Desktop** is installed and up to date against the official `https://releases.herdr.dev/app/latest.json` feed, installs or upgrades Herdr via its official installer if missing/outdated, deploys all 3 mods + 9 themes + `thiscloud-herdr` layout + multi-home Pi extensions, and sets `thiscloud-herdr` as the default layout.

1. **Download the release binary and checksums** from `https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/latest`:
   - Linux x64: `thiscloud-mod-herdr-installer-linux-amd64`
   - Linux ARM64: `thiscloud-mod-herdr-installer-linux-arm64`
   - Windows x64: `thiscloud-mod-herdr-installer-windows-amd64.exe`
   - macOS Apple Silicon: `thiscloud-mod-herdr-installer-darwin-arm64`
   - Checksums: `SHA256SUMS.txt`
2. **Verify SHA-256 checksum** before executing (see [references/install-and-verify.md](references/install-and-verify.md)).
3. **Run the installer**:
   - Linux / macOS:
     ```bash
     chmod +x ./thiscloud-mod-herdr-installer-<platform>
     ./thiscloud-mod-herdr-installer-<platform> --dry-run
     ./thiscloud-mod-herdr-installer-<platform>
     ```
   - Windows (PowerShell):
     ```powershell
     .\thiscloud-mod-herdr-installer-windows-amd64.exe --dry-run
     .\thiscloud-mod-herdr-installer-windows-amd64.exe
     ```
   - Optional flags: `--skip-herdr` (install mod only), `--force-herdr` (force Herdr reinstall), `--no-default` (keep current layout), `--target <dir>`, `--agent-dir <dir>` (repeatable), `--version`.

## Developer / source-checkout install path

When working directly inside a local clone of `thiscloud-mod-herdr` (requires Node.js >= 22):

```bash
npm run check
npm run install:herdr
node tools/install.mjs --status
```

## Verification (observable success signals)

Run and report every check:

```bash
herdr-app check ~/.config/herdr-app/mods/thiscloud-gentle-panel
herdr-app check ~/.config/herdr-app/mods/thiscloud-tabs
herdr-app check ~/.config/herdr-app/mods/thiscloud-sidebar
herdr-app status
```

Expected signals:
- All three `herdr-app check` commands exit `0` with `check passed: ...`.
- `herdr-app status` reports `"errors": []` and `"layout": "thiscloud-herdr"` (once Herdr is open).

## Optional offline voice setup (`F8` & `📎` attachments)

Only needed once per machine if the user wants offline voice dictation and local audio/video transcription via **Telegram TinyASR INT4** (`~45 MB` on disk, `~90 MiB` RAM, `0 MB` VRAM; requires Node.js >= 22 + Rust `cargo` + `git`, or Python/`uv` only if installing the optional Parakeet fallback via `--engine parakeet|all`):

```bash
npm run setup:voice -- --dry-run
npm run setup:voice
```

## Safe session refresh (only after `extensions/` changes)

1. Clear stale compiled Pi extensions cache: `rm -rf ~/.cache/pi-tmp/jiti`.
2. Inspect terminals with `hc ls` and send `hc send <address> "/reload"` **only** to `gentle-shell` / `pi` terminals in `idle` or `done` state. Report any `working` sessions that were skipped.

## References

- Detailed installer flags, SHA-256 verification, vanilla Pi, and voice options: [references/install-and-verify.md](references/install-and-verify.md)
- Common issues and safe recovery steps: [references/troubleshooting.md](references/troubleshooting.md)
