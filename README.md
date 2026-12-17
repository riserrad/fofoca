<div align="center">

**English** · [Português (Brasil)](./README.pt-BR.md)

# Fofoca

**Get the best out of every AI coding CLI by letting different harnesses work - and talk - side by side.**

A local-first desktop terminal orchestrator for Antigravity CLI, Claude Code, and native/WSL shells.

[![CI](https://github.com/riserrad/fofoca/actions/workflows/ci.yml/badge.svg)](https://github.com/riserrad/fofoca/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL-informational)](#prerequisites)
[![Status](https://img.shields.io/badge/status-v0.1%20pre--release-orange)](https://github.com/riserrad/fofoca/discussions/95)

[Why Fofoca?](#why-fofoca) · [Highlights](#highlights) · [Quick Start](#quick-start) · [Architecture](./docs/architecture.md) · [Roadmap](https://github.com/riserrad/fofoca/discussions/95) · [Contributing](./CONTRIBUTING.md)

</div>

<!-- Uncomment once docs/assets/fofoca-demo.gif is recorded:
<p align="center">
  <img src="./docs/assets/fofoca-demo.gif" alt="Fofoca Demo - Tabs, Git Worktree Isolation, and Canvas Agent Wiring" width="900" />
</p>
-->

---

## Why Fofoca?

_Fofoca_ is Brazilian Portuguese for **gossip** - passing information along by word of mouth. In the app, your AI agents do the same: they pass context directly across terminals on their own, so you don't have to copy and paste back and forth.

In agentic coding, **the harness makes all the difference**. Different CLI harnesses excel at different tasks - architecture, deep refactoring, verification, or shell workflows - yet running them concurrently usually leads to lost TUI tabs and `.git/index.lock` collisions. Fofoca lets you combine heterogeneous harnesses and extract the full potential of each one.

```mermaid
flowchart LR
    subgraph WT1["Git Worktree: feat/plan"]
        A["Claude Code"]
    end
    subgraph WT2["Git Worktree: feat/impl"]
        B["Antigravity CLI"]
    end
    M["Local MCP Broker (127.0.0.1)"]

    A <-->|"1. Visual Canvas Wire"| B
    A <-->|"2. MCP (fofoca_*)"| M
    B <-->|"2. MCP (fofoca_*)"| M
```

---

## Highlights

- **Tabs & Infinite Canvas, Zero State Loss** - Switch between persistent Vertical Tabs and a spatial Canvas of live, resizable terminal cards without resetting running TUIs or scrollback.
- **Visual Agent Wiring & Auto-Wake** - Draw unidirectional (`A → B`) or bidirectional (`A ↔ B`) wires on the Canvas so connected harnesses discover peers and exchange MCP messages locally, waking idle agents when a message arrives.
- **One-Toggle Git Worktree Isolation** - Launch each agent on its own branch and worktree folder from the launcher so parallel sessions never collide on files or `.git/index.lock` ([ADR 0003](./docs/adr/0003-git-worktree-isolation.md)).
- **First-Class CLI Launchers** - Dedicated launchers for **Antigravity CLI** (`agy`) and **Claude Code** (`claude`), plus native/WSL shells; Claude receives an ephemeral per-session `--mcp-config` and `agy` uses a Fofoca-managed plugin, never editing your own CLI settings files.
- **Cross-Platform, WSL & Bilingual** - Native ConPTY and `wsl.exe` distro integration on Windows, POSIX PTY on macOS and Linux, with instant `en-US` / `pt-BR` UI switching.

---

## Quick Start

> Pre-built installers for Windows, macOS, and Linux are tracked for [`v0.1`](https://github.com/riserrad/fofoca/discussions/95). To run from source (requires **Node.js ≥ 20** and C++ build tools - see [Prerequisites](#prerequisites)):

```bash
git clone https://github.com/riserrad/fofoca.git
cd fofoca
npm install
npm run rebuild-pty
npm run dev
```

### Prerequisites

- **Node.js LTS** (`>= 20.0.0`)
- **Native C++ build tools** (to compile `node-pty` for Electron):
  - **Windows**: Visual Studio 2022 Build Tools (_Desktop development with C++_ + _Spectre-mitigated libraries_)
  - **macOS**: Xcode Command Line Tools (`xcode-select --install`)
  - **Linux**: `python3`, `make`, `g++`
- **AI CLI Harnesses (optional)**: Install **Antigravity CLI** (`agy`) and/or **Claude Code** (`claude`) natively or inside WSL for automatic detection and Canvas MCP integration.

<details>
<summary><strong>Platform build notes & verification commands</strong></summary>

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

| Shortcut (`Win/Linux` · `macOS`)     | Action                     |
| :----------------------------------- | :------------------------- |
| `Ctrl+N` · `Cmd+N`                   | Open New Instance launcher |
| `Ctrl+1..9` · `Cmd+1..9`             | Switch to tab 1-9          |
| `Ctrl+Tab` / `Ctrl+Shift+Tab`        | Cycle tabs                 |
| `Ctrl+W` · `Cmd+W`                   | Close active tab           |
| `Ctrl+Shift+F` · `Cmd+Shift+F`       | Toggle terminal search bar |
| `Ctrl+Shift+C` / `V` · `Cmd+C` / `V` | Copy / Paste in terminal   |
| `Shift+Enter`                        | New line in harness prompt |

</details>

---

## Local-First & Privacy

- **Bring your own CLIs** - Fofoca is not an IDE replacement, proprietary LLM wrapper, or cloud service. It orchestrates the CLI tools already installed on your machine with zero user accounts or hosted backends.
- **Non-destructive Git by design** - Worktree isolation only runs `git worktree add`: it does not install dependencies or copy `.env` files, never deletes branches, and never force-removes dirty worktrees. Closing a tab or card never deletes files, and peers see only committed work - commit before asking for review ([ADR 0003](./docs/adr/0003-git-worktree-isolation.md)).
- **Transparent network footprint** - The MCP Broker binds strictly to `127.0.0.1` (the CLIs you launch, such as `agy` or `claude`, make their own network requests). The **only** outbound request Fofoca itself makes is an opt-out, notify-only GitHub Releases check (at most once every 24h on launch) that sends no app version, identifiers, or usage data - GitHub sees your IP like any standard HTTP request. Disable it anytime in **Settings** ([details](./docs/architecture.md#key-subsystems)).

---

## Roadmap & Documentation

Feature discovery and triage happen openly in [**GitHub Discussions**](https://github.com/riserrad/fofoca/discussions):

- **Roadmap & Ideas**: [Product Roadmap & Triage Radar (`v0.1` & beyond)](https://github.com/riserrad/fofoca/discussions/95) · [Propose or Vote on Ideas](https://github.com/riserrad/fofoca/discussions/categories/ideas)
- **Architecture & ADRs**: [Architecture Overview](./docs/architecture.md) · [ADR 0001 (Stack)](./docs/adr/0001-electron-node-pty-stack.md) · [ADR 0002 (Canvas & MCP)](./docs/adr/0002-canvas-and-mcp-communication.md) · [ADR 0003 (Git Worktrees)](./docs/adr/0003-git-worktree-isolation.md)
- **Contributing & Governance**: [Contributing Guide](./CONTRIBUTING.md) · [Agentic Development](./docs/agentic-development.md) · [AGENTS.md](./AGENTS.md) · [Security Policy](./SECURITY.md) · [Code of Conduct](./CODE_OF_CONDUCT.md)

## License

[MIT](./LICENSE) © 2026 Ricardo Serradas
