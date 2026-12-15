# Installation & Verification Reference

## Standard multi-home install

`scripts/install.mjs` discovers agent homes in this order:
1. `PI_CODING_AGENT_DIR` (if set)
2. `~/.gentle-shell/agent` (if directory exists)
3. `~/.pi/agent` (vanilla Pi, if directory exists)
4. All existing provisioned homes listed in `~/.gentle-shell/config.json`
5. Any custom directories in `<target>/gentle-shell-roots.json`

Useful flags:

```bash
# Preview every file operation without writing
node scripts/install.mjs --dry-run

# Install into a custom Herdr home and explicit vanilla Pi home
node scripts/install.mjs --target /path/to/herdr-app --agent-dir "$HOME/.pi/agent"

# Inspect installed status (layout, theme, mods, F8 keybinding, voice runtime, Pi extensions)
node scripts/install.mjs --status

# Cleanly uninstall all managed files and restore keys.json / -builtin:mcp
node scripts/install.mjs --uninstall
```

## Offline voice bootstrap (`scripts/setup-voice.mjs`)

```bash
# Preview actions without downloading or installing
node scripts/setup-voice.mjs --dry-run

# Install only @picovoice/pvrecorder-node@1.2.9 (if you already have a voice model/venv)
node scripts/setup-voice.mjs --skip-model

# Full bootstrap: PvRecorder + CPU Parakeet TDT 0.6B v3 int8 (~641 MB, 0 MB VRAM)
npm run setup:voice
```

Environment overrides respected at runtime:
- `PI_VOICE_ENGINE`: `auto` (default: `parakeet → whisper-npu → moonshine`), `parakeet`, `whisper-npu`, `whisper`, `moonshine`.
- `PI_VOICE_PARAKEET_HOME`, `PI_VOICE_NPU_HOME`, `PI_VOICE_ASR_HOME`, `PI_MOONSHINE_HOME`: custom runtime roots.
