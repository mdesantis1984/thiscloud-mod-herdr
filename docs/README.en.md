# Thiscloud Mod Herdr Documentation

[Home](../README.en.md) · [Español](README.md)

This hub organizes every guide in the repository — from a zero-jargon beginner walkthrough to the modular Clean Architecture blueprint.

## Choose your path

| Goal | Start here | What you get |
| --- | --- | --- |
| Brand new to AI terminal workspaces | [Getting Started](getting-started.en.md) ([Español](getting-started.md)) | Plain-language overview, one-step install, and 3-minute tour |
| Quick install or copy-paste AI prompt | [Main README](../README.en.md) ([Español](../README.md)) | Cross-platform installer, live screenshots, and copy-paste agent prompt |
| Automate install/diagnosis from an AI agent | [Portable Agent Skill](../skill/thiscloud-mod-herdr/SKILL.md) | Native binary install, SHA-256 verification, and troubleshooting |
| Understand Clean Architecture & growth rules | [Architecture](architecture.en.md) ([Español](architecture.md)) | Vertical slices, unidirectional dependency guard, IPC contracts, Mermaid diagrams |
| Contribute & review PRs | [Contributing](../CONTRIBUTING.md) & [Governance](governance.md) | Gitflow, PR policy, TDD workflow, and architectural checks |
| Security & third-party licenses | [Security](../SECURITY.md), [Third-Party Notices](../THIRD_PARTY_NOTICES.md), [MIT](../LICENSE) | Vulnerability reporting and upstream credits |

## Module-by-module guide

Each area of the interface has a dedicated, jargon-free guide (in Spanish, with exact UI labels):

| Module | Guide | What it covers |
| --- | --- | --- |
| **Workspace & Sidebar** | [workspace-and-sidebar.md](modules/workspace-and-sidebar.md) | Active/inactive projects, search, multi-home `+` menu, and context menus |
| **Composer & Offline Voice (`F8`)** | [composer-and-voice.md](modules/composer-and-voice.md) | Rich prompt input, attachments, offline dictation, voice dictionary, and transcription |
| **Agents & Live Jobs** | [agents-and-jobs.md](modules/agents-and-jobs.md) | Parallel subagents vs tool calls, live streaming jobs, pause/resume, and cancel |
| **Files & Git Changes** | [files-and-changes.md](modules/files-and-changes.md) | Workspace explorer, unclipped context menus, floating viewer, and structured diffs |
| **MCP, Integrations & Providers** | [mcp-and-integrations.md](modules/mcp-and-integrations.md) | Per-session/global MCP toggles, cache-free reconnect, official brand icons, and bridge sign-in |
| **Settings, Themes & Updates** | [settings-models-and-updates.md](modules/settings-models-and-updates.md) | 9 live themes, typography & Reading Desk, profiles, stack updates, and Changelog |

## Documentation contract

- Spanish is the primary documentation language with linked English mirrors (`README.en.md`, `docs/README.en.md`, `docs/getting-started.en.md`, `docs/architecture.en.md`); code identifiers and tests stay in English.
- Every screenshot is captured live inside an isolated `Xvfb` sandbox with synthetic demo data.
- All local Markdown links are validated automatically with `npm run docs:check`.
