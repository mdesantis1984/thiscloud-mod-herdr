# Installation & Verification Reference

## 1. Native cross-platform binary installer (recommended)

Download the matching binary + `SHA256SUMS.txt` from [GitHub Releases](https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/latest).

### Verify SHA-256 before running

```bash
# Linux
sha256sum -c --ignore-missing SHA256SUMS.txt

# macOS
shasum -a 256 -c --ignore-missing SHA256SUMS.txt
```

```powershell
# Windows (PowerShell)
Get-FileHash .\thiscloud-mod-herdr-installer-windows-amd64.exe -Algorithm SHA256
# Compare with the matching line in SHA256SUMS.txt
```

### What the binary installer does automatically

1. Checks the installed Herdr Desktop version against `https://releases.herdr.dev/app/latest.json` (strict HTTPS allowlist; never modifies Herdr binaries directly).
2. If Herdr is missing or outdated (`installed < latest`), invokes Herdr's official installer (`install.sh` on Linux/macOS or `install.ps1` on Windows). If Herdr is already up to date, skips download cleanly.
3. Deploys the embedded `thiscloud-herdr` layout, all 9 live themes, all 3 mods (`thiscloud-gentle-panel`, `thiscloud-sidebar`, `thiscloud-tabs`), runtime helpers (`herdr-voice-bridge.mjs`, `herdr-stack-updater.mjs`, `herdr-bootstrap.mjs`), and Pi/Gentle Shell extensions into every discovered agent home.
4. Sets `layout: "thiscloud-herdr"` in Herdr's `shared.json` (unless `--no-default` is passed) and merges the `F8` voice shortcut into `keys.json` losslessly.

### Supported binary flags

| Flag | Purpose |
| --- | --- |
| `--dry-run` | Preview all planned actions without modifying files or installing Herdr. |
| `--skip-herdr` | Skip checking/installing/updating Herdr Desktop and only install the mod. |
| `--force-herdr` | Force reinstalling Herdr Desktop even if already up to date. |
| `--no-default` | Install the mod without changing Herdr's active default layout. |
| `--target <dir>` | Custom Herdr configuration directory (e.g. for an isolated test sandbox). |
| `--agent-dir <dir>` | Explicit Pi/Gentle Shell agent directory (repeatable). |
| `--version` | Print embedded mod version and build commit. |

## 2. Source-checkout install (`tools/install.mjs`)

`tools/install.mjs` discovers agent homes in this order:
1. `PI_CODING_AGENT_DIR` (if set)
2. `~/.gentle-shell/agent` (if directory exists)
3. `~/.pi/agent` (vanilla Pi, if directory exists)
4. All existing provisioned homes listed in `~/.gentle-shell/config.json`
5. Any custom directories in `<target>/gentle-shell-roots.json`

Useful commands from a local clone:

```bash
# Preview every file operation without writing
node tools/install.mjs --dry-run

# Install into a custom Herdr home and explicit vanilla Pi home
node tools/install.mjs --target /path/to/herdr-app --agent-dir "$HOME/.pi/agent"

# Inspect installed status (layout, themes, mods, F8 keybinding, voice runtime, Pi extensions)
node tools/install.mjs --status

# Cleanly uninstall all managed files and restore keys.json / -builtin:mcp
node tools/install.mjs --uninstall

# Rebuild cross-platform release binaries into release/{linux,windows,mac}/
npm run build:release
```

## 3. Offline voice bootstrap (`runtime/setup-voice.mjs`)

```bash
# Preview actions without downloading or installing
node runtime/setup-voice.mjs --dry-run

# Default bootstrap: PvRecorder + native Rust Telegram TinyASR INT4 (~45 MB, ~90 MiB RAM, 0 MB VRAM)
npm run setup:voice

# Optional: install Parakeet TDT 0.6B v3 int8 (~745 MB) or both engines
node runtime/setup-voice.mjs --engine parakeet
node runtime/setup-voice.mjs --engine all

# Install only @picovoice/pvrecorder-node@1.2.9 (if you already provisioned models)
node runtime/setup-voice.mjs --skip-model
```

Environment overrides respected at runtime (also configurable live in *Settings → Dictado y onda de voz*):
- `PI_VOICE_ENGINE`: `auto` (default: `tinyasr → parakeet → whisper-npu → moonshine`), `tinyasr`, `parakeet`, `whisper-npu`, `whisper`, `moonshine`.
- `PI_VOICE_LANGUAGE`: `es`, `en`, `pt`, `it`, or `auto`.
- `PI_TRANSCRIBE_ENGINE`: `auto` (default: `tinyasr → faster-whisper`), `tinyasr`, `whisper`.
- `PI_VOICE_TINYASR_HOME`, `PI_VOICE_PARAKEET_HOME`, `PI_VOICE_NPU_HOME`, `PI_VOICE_ASR_HOME`, `PI_MOONSHINE_HOME`: custom runtime roots.
