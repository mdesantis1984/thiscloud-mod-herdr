# Getting Started from Scratch

[Home](../README.en.md) · [Documentation](README.en.md) · [Español](getting-started.md)

This guide uses **plain, jargon-free language** so anyone can install and use **Thiscloud Mod Herdr** — even if you have never worked with terminal AI coding assistants before.

## What is Thiscloud Mod Herdr?

AI coding assistants like **Gentle Shell** or **Pi** normally live inside a black text-only terminal, which makes it hard to browse files, inspect edits, attach screenshots or audio, or watch long-running tasks.

**Thiscloud Mod Herdr** upgrades [Herdr Desktop](https://herdr.dev) into a complete visual workspace for your AI assistant:

- **Left sidebar**: your projects cleanly grouped (active projects on top, inactive projects collapsible).
- **Center**: your live conversation with the AI plus a modern **bottom composer** where you can type multi-line messages, attach images/audio/video, or **dictate offline with `F8`**.
- **Right Activity Rail**: one-click access to **Files**, **Changes**, **Tasks**, **Agents & live Jobs**, **Integrations**, **MCP Servers**, **Sessions**, and **Settings**.

---

## Step 1: Choose how to install

### Option A — Native automatic installer (easiest, recommended)

Download the binary for your operating system from [GitHub Releases](https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/latest):

| Operating System | File to download |
| --- | --- |
| **Windows (64-bit)** | `thiscloud-mod-herdr-installer-windows-amd64.exe` |
| **Linux (x64)** | `thiscloud-mod-herdr-installer-linux-amd64` |
| **Linux (ARM64)** | `thiscloud-mod-herdr-installer-linux-arm64` |
| **macOS (Apple Silicon)** | `thiscloud-mod-herdr-installer-darwin-arm64` |

When you run it, the installer automatically:
1. Checks whether **Herdr Desktop** is installed and up to date.
2. Installs or upgrades Herdr from official `herdr.dev` releases only when needed.
3. Installs **Thiscloud Mod Herdr** (3 mods, 9 themes, default layout, and multi-home Pi extensions) and activates it by default.

On **Linux or macOS**:
```bash
chmod +x ./thiscloud-mod-herdr-installer-*
./thiscloud-mod-herdr-installer-*
```

On **Windows (PowerShell)**:
```powershell
.\thiscloud-mod-herdr-installer-windows-amd64.exe
```

### Option B — Let your AI agent install it for you

If you already use **Antigravity, Claude Code, Codex, Gentle Shell, or Cursor**, copy and paste the single prompt box from **"Use it from an AI agent"** in the [English README](../README.en.md#use-it-from-an-ai-agent-copy--paste).

---

## Step 2: Your 3-minute first tour

1. **Open Herdr**: the **Thiscloud** workspace is already active.
2. **Open a project folder**: click **`+`** next to `Spaces` in the left sidebar, pick your project folder, and launch **Gentle Shell** or **Pi**.
3. **Write or dictate your first request**:
   - Type in the bottom composer (`Shift+Enter` for a new line, `Enter` to send).
   - Press **`F8`** (or click the microphone icon) to dictate locally without cloud APIs using the built-in **Telegram TinyASR INT4** engine (`~90 MiB` RAM, `0 MB` VRAM).
   - Click the paperclip (`📎`) to attach images, audio, or video files (audio/video is transcribed locally on CPU).
4. **Explore the right Activity Rail**:
   - **Files**: browse, search, open, or right-click files.
   - **Changes**: review exact line-by-line edits made by the AI.
   - **Agents & Jobs**: watch subagents and long background commands stream live (and pause/resume or cancel them).
   - **Settings (`⚙`)**: switch between **9 live themes**, adjust font sizes, or run stack updates in one click.

---

## Step 3: Verify everything is healthy

Run in any terminal:

```bash
herdr-app status
```

If `"layout": "thiscloud-herdr"` and `"errors": []` appear, you are ready to go.

## Next step

Explore every screen in plain language in the [module guides](README.en.md#module-by-module-guide).
