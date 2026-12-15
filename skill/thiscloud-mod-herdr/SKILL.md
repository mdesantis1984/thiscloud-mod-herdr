---
name: thiscloud-mod-herdr
description: Install, verify, configure offline voice, and troubleshoot Thiscloud Mod Herdr on Herdr Desktop for both Gentle Shell Pi and vanilla Pi without mutating upstream binaries.
---

# Thiscloud Mod Herdr — Portable Agent Skill

Use this skill when installing, updating, verifying, or diagnosing `Thiscloud Mod Herdr` on a user's machine.

## Hard rules

1. **Never mutate third-party binaries or packages** (`herdr-app`, `herdr-core`, `gentle-pi`, `pi-bridge-cli-agy`). Only run repository scripts (`scripts/install.mjs`, `scripts/setup-voice.mjs`).
2. **Never write runtime/temp files inside `~/.config/herdr-app/mods/`**. Herdr watches `mods/` for hot-reload; runtime data belongs under `~/.config/herdr-app/data/`.
3. **Never interrupt active (`working`) Pi/Gentle Shell sessions** when reloading extensions. Only send `/reload` to `idle` or `done` sessions.
4. **Never copy or read tokens from `auth.json` for CLI bridges**. Antigravity CLI (`agy`) uses only `agy login --status`, `agy login`, and `agy logout`.

## Standard workflow

1. **Validate repository health**:
   ```bash
   npm run check
   ```
2. **Install multi-home** (auto-discovers `~/.gentle-shell/*` and `~/.pi/agent`, or pass repeatable `--agent-dir <path>`):
   ```bash
   npm run install:herdr
   node scripts/install.mjs --status
   ```
3. **Verify Herdr mod loading**:
   ```bash
   herdr-app check ~/.config/herdr-app/mods/thiscloud-gentle-panel
   herdr-app check ~/.config/herdr-app/mods/thiscloud-tabs
   herdr-app status
   ```
   Confirm `herdr-app check` exits `0` and `herdr-app status` shows `"errors": []`.
4. **Optional offline voice bootstrap** (needed once on fresh machines for `F8` / mic dictation):
   ```bash
   npm run setup:voice -- --dry-run
   npm run setup:voice
   ```
5. **Refresh live Pi sessions safely** (only after `extensions/` changed):
   - Clear Pi jiti cache (`rm -rf ~/.cache/pi-tmp/jiti`) so stale compiled extensions are not reused.
   - List active terminals with `hc ls` and send `hc send <address> "/reload"` **only** to `gentle-shell` / `pi` terminals whose status is `idle` or `done`.

## References

- Detailed installation, vanilla Pi, and voice options: [references/install-and-verify.md](references/install-and-verify.md)
- Common issues and recovery steps: [references/troubleshooting.md](references/troubleshooting.md)
