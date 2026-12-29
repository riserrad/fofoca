<div align="center">

**English** · [Português (Brasil)](./README.pt-BR.md)

# Fofoca

**Get the best out of every AI coding CLI by letting them work - and talk - side by side.**

A local-first desktop terminal orchestrator for Antigravity CLI, Claude Code, and your regular shells (including WSL on Windows).

[![CI](https://github.com/riserrad/fofoca/actions/workflows/ci.yml/badge.svg)](https://github.com/riserrad/fofoca/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL-informational)](#prerequisites)
[![Status](https://img.shields.io/badge/status-v0.1%20pre--release-orange)](https://github.com/riserrad/fofoca/milestone/1)

[Why Fofoca?](#why-fofoca) · [Highlights](#highlights) · [Quick Start](#quick-start) · [Architecture](./docs/architecture.md) · [Roadmap](https://github.com/riserrad/fofoca/milestone/1) · [Contributing](./CONTRIBUTING.md)

</div>

<p align="center">
  <img src="./docs/assets/fofoca-demo.gif" alt="Fofoca Demo - Tabs, Git Worktree Isolation, and Canvas Agent Wiring" width="900" />
</p>

---

## Why Fofoca?

_Fofoca_ is Brazilian Portuguese for **gossip** - passing information along by word of mouth. In the app, your AI agents do the same: they pass context directly across terminals on their own, so you don't have to copy and paste back and forth.

When coding with AI agents, **the harness - the CLI tool wrapped around the model - makes all the difference**. Different CLIs excel at different tasks - architecture, deep refactoring, verification, or shell workflows - yet running them in parallel usually turns into a mess of terminal tabs and agents stepping on each other's files and Git state. Fofoca lets you run different CLIs together and get the best out of each one.

```mermaid
flowchart LR
    subgraph WT1["Git Worktree: feat/plan"]
        A["Claude Code"]
    end
    subgraph WT2["Git Worktree: feat/impl"]
        B["Antigravity CLI"]
    end
    M["Fofoca message hub (runs locally)"]

    A <-->|"1. You draw a wire"| B
    A <-->|"2. Send / read messages"| M
    B <-->|"2. Send / read messages"| M
```

---

## Highlights

- **Tabs & Infinite Canvas, nothing resets** - Switch between vertical tabs and a canvas of live, resizable terminal cards without restarting what's running or losing terminal history.
- **Visual Agent Wiring & Auto-Wake** - Draw one-way (`A → B`) or two-way (`A ↔ B`) wires on the Canvas so connected agents can see and message each other through MCP (the standard protocol AI CLIs use to call tools), waking idle agents when a message arrives.
- **One-Toggle Git Worktree Isolation** - Launch each agent on its own branch and Git worktree (a separate checkout of the same repo) from the launcher so parallel agents never overwrite each other's work ([design notes](./docs/adr/0003-git-worktree-isolation.md)).
- **Actionable Roles & Custom Categories** - Assign built-in or custom roles (with guidelines and guardrails) per session; Fofoca injects them ephemerally without editing your repo or global CLI config, and exposes peer roles on the Canvas ([design notes](./docs/adr/0004-actionable-roles.md)).
- **Built-in CLI Launchers** - Dedicated launchers for **Antigravity CLI** (`agy`) and **Claude Code** (`claude`), plus regular and WSL shells; Fofoca connects them automatically (a temporary config for Claude Code, a Fofoca-owned plugin for `agy`) and never edits your own CLI settings.
- **Windows, macOS, Linux & WSL** - Runs natively on all three, detects your WSL distros automatically, and switches the UI between English and Portuguese (Brazil) instantly.

---

## Quick Start

### Install on Windows

1. Download `fofoca-<version>-setup.exe` from [GitHub Releases](https://github.com/riserrad/fofoca/releases) and run it. You do not need Node.js or build tools. It installs for your user only and adds Start Menu and Desktop shortcuts.
2. The build is **unsigned**, so Windows SmartScreen warns you: choose **More info → Run anyway**.

**Uninstalling:** quit Fofoca first, so it can clean up its plugin inside WSL, then remove it from **Settings → Apps → Installed apps**.

- Your workspace, settings and custom roles stay in `%APPDATA%\fofoca`, and your git worktrees and branches are not touched. To erase Fofoca's data, delete that folder manually.
- If Fofoca crashed or was force-closed, run `rm -rf ~/.gemini/config/plugins/fofoca` in each WSL distro where you used `agy`.

### Install on macOS

Requires a Mac with Apple Silicon (M1 or later) and macOS 13 Ventura or later. Intel Macs are not supported.

1. Download `fofoca-<version>-arm64.dmg` from [GitHub Releases](https://github.com/riserrad/fofoca/releases) and open it.
2. Drag **Fofoca** to **Applications**, then eject the disk image.
3. Open Fofoca from Applications. The first time, macOS asks you to confirm an app downloaded from the internet: choose **Open**.

**Uninstalling:** quit Fofoca, then move it from **Applications** to the Trash.

- Your workspace, settings and custom roles stay in `~/Library/Application Support/fofoca`, logs stay in `~/Library/Logs/Fofoca`, and your git worktrees and branches are not touched. To erase Fofoca's data, delete those two folders manually.
- If Fofoca crashed or was force-closed, run `rm -rf ~/.gemini/config/plugins/fofoca` if you used `agy`.

A Linux installer is not available yet: [run from source](#run-from-source).

### Run from source

Requires **Node.js ≥ 22.22.2** and C++ build tools (see [Prerequisites](#prerequisites)):

```bash
git clone https://github.com/riserrad/fofoca.git
cd fofoca
npm install
npm run rebuild-pty # compile the terminal library for Electron
npm run dev
```

### Prerequisites

- **Node.js** (`^22.22.2 || ^24.15.0 || >=26.0.0`)
- **Native C++ build tools** (to compile `node-pty`, the terminal library, for Electron):
  - **Windows**: Visual Studio 2022 Build Tools (_Desktop development with C++_ + _Spectre-mitigated libraries_)
  - **macOS**: Xcode Command Line Tools (`xcode-select --install`)
  - **Linux**: `python3`, `make`, `g++`
- **AI coding CLIs (optional)**: Install **Antigravity CLI** (`agy`) and/or **Claude Code** (`claude`), on your OS or inside WSL; Fofoca detects them and connects them on the Canvas.

<details>
<summary><strong>Troubleshooting & contributor commands</strong></summary>

<br />

- **Windows PowerShell**: If script execution policy blocks `npm.ps1`, invoke `npm.cmd` and `npx.cmd` (e.g., `npm.cmd run dev`).
- **macOS / Node 24+ & `ignore-scripts`**: `npm run rebuild-pty` and `npm run dev` automatically run `npm run ensure-runtime` to verify/fetch the Electron binary and fix macOS `node-pty` `spawn-helper` permissions.

```bash
npm run lint        # Biome lint & format check
npm run typecheck   # TypeScript check (Main, Preload, Renderer)
npm run test        # Vitest unit tests
npm run build       # Production bundle via electron-vite
npm run check       # Full verification gate (lint + typecheck + test + build)
```

</details>

<details>
<summary><strong>Keyboard Shortcuts</strong></summary>

<br />

| Shortcut (`Win/Linux` · `macOS`)                                                                   | Action                              |
| :------------------------------------------------------------------------------------------------- | :---------------------------------- |
| `Ctrl+N` · `Cmd+N`                                                                                 | Open New Instance launcher          |
| `Ctrl+1..9` · `Cmd+1..9`                                                                           | Switch to tab 1-9                   |
| `Ctrl+Tab` / `Ctrl+Shift+Tab`                                                                      | Cycle tabs                          |
| `Ctrl+W` · `Cmd+W`                                                                                 | Close active tab (Tabs view)        |
| `Ctrl+Shift+F` · `Cmd+Shift+F`                                                                     | Toggle terminal search bar          |
| `Ctrl+C` (when text is selected) / `Ctrl+Shift+C` (Win) · `Ctrl+Shift+C` (Linux) · `Cmd+C` (macOS) | Copy in terminal                    |
| `Ctrl+V` / `Ctrl+Shift+V` (Win) · `Ctrl+Shift+V` (Linux) · `Cmd+V` (macOS)                         | Paste in terminal                   |
| `Shift+drag` · `Option+drag`                                                                       | Select text when TUI captures mouse |
| `Shift+Enter`                                                                                      | New line in agent prompt            |

</details>

---

## Local-First & Privacy

- **Bring your own CLIs** - Fofoca is not an IDE replacement, proprietary LLM wrapper, or cloud service. It runs the CLI tools already installed on your machine with zero user accounts or hosted backends.
- **Non-destructive Git by design** - Worktree isolation only runs `git worktree add`: it does not install dependencies or copy `.env` files, never deletes branches, and never force-removes worktrees with uncommitted changes. Closing a tab or card never deletes files, and connected agents only see each other's committed work - commit before asking for a review ([design notes](./docs/adr/0003-git-worktree-isolation.md)).
- **Transparent network footprint** - Fofoca's message hub only accepts connections from your own machine (`127.0.0.1`); the CLIs you launch, such as `agy` or `claude`, make their own network requests. The **only** outbound request Fofoca itself makes is an update check on GitHub Releases (at most once every 24 hours on launch; you can turn it off, and it only notifies, never downloads). It sends no app version, identifiers, or usage data - GitHub sees your IP like any standard HTTP request. Disable it anytime in **Settings** ([details](./docs/architecture.md#key-subsystems)).
- **Diagnostic log** - Fofoca keeps a local log to help diagnose startup and launch failures. It rotates across 3 files of 2 MB each (older entries are deleted) and is never uploaded. Sensitive environment values, MCP tokens, known workspace and home paths and common credential formats are masked. **Review the log before attaching it to an issue:** it includes custom role names and error text, which may contain information the masking does not recognize ([details](./docs/architecture.md#key-subsystems)).

  | OS      | Installed app                      | From source (`npm run dev`)            |
  | :------ | :--------------------------------- | :------------------------------------- |
  | Windows | `%APPDATA%\fofoca\logs\fofoca.log` | `%APPDATA%\fofoca-dev\logs\fofoca.log` |
  | macOS   | `~/Library/Logs/Fofoca/fofoca.log` | `~/Library/Logs/Electron/fofoca.log`   |
  | Linux   | `~/.config/fofoca/logs/fofoca.log` | `~/.config/fofoca-dev/logs/fofoca.log` |

---

## Roadmap & Documentation

Feature ideas, bugs, and the product roadmap are tracked in [**GitHub Issues**](https://github.com/riserrad/fofoca/issues) (`triage:*` labels + Milestones), while announcements and Q&A live in [**GitHub Discussions**](https://github.com/riserrad/fofoca/discussions):

- **Roadmap & Ideas**: [`v0.1` milestone](https://github.com/riserrad/fofoca/milestone/1) · [Roadmap portal](https://github.com/riserrad/fofoca/discussions/95) · [Propose a feature (Issue)](https://github.com/riserrad/fofoca/issues/new/choose)
- **Architecture & design decisions (ADRs)**: [Architecture Overview](./docs/architecture.md) · [ADR 0001 (Stack)](./docs/adr/0001-electron-node-pty-stack.md) · [ADR 0002 (Canvas & MCP)](./docs/adr/0002-canvas-and-mcp-communication.md) · [ADR 0003 (Git Worktrees)](./docs/adr/0003-git-worktree-isolation.md) · [ADR 0004 (Roles)](./docs/adr/0004-actionable-roles.md)
- **Contributing & Governance**: [Contributing Guide](./CONTRIBUTING.md) · [Developing Fofoca with AI agents](./docs/agentic-development.md) · [AGENTS.md](./AGENTS.md) · [Security Policy](./SECURITY.md) · [Code of Conduct](./CODE_OF_CONDUCT.md)

## Inspired by

Fofoca is inspired by [Clubhouse](https://github.com/Agent-Clubhouse/Clubhouse), an open source desktop app for orchestrating AI coding agents. Fofoca is an independent project with its own codebase. Thanks to the Clubhouse maintainers and contributors for the ideas they put out in the open.

## License

[MIT](./LICENSE) © 2026 Ricardo Serradas
