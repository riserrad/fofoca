**English** | [Português (Brasil)](./README.pt-BR.md)

# Fofoca

**Fofoca** is a cross-platform desktop multi-terminal orchestrator designed to run and coordinate multiple AI CLI harnesses (Antigravity CLI, Claude Code, Copilot CLI, and more) side by side.

> **Status**: Phase 2 (Interactive Canvas) and Phase 3 Core (Local MCP Broker + Claude Code CLI support) are live — switch between persistent Vertical Tabs and an interactive Node Canvas with live terminal cards, unidirectional/bidirectional agent wiring, first-class Antigravity (`agy`) and Claude Code (`claude`) launchers, WSL support, and bilingual UI (`en-US` / `pt-BR`).

---

## Roadmap

| Phase                                | Scope                                                                                                                                                                                                                                  | Status               |
| :----------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------- |
| **Phase 1 — MVP**                    | Multi-terminal desktop app (Windows, macOS, Linux + WSL) with vertical tabs, live activity status (`busy`/`idle`/`exited`), Antigravity CLI launcher, and workspace persistence.                                                       | **Implemented**      |
| **Phase 2 — Infinite Canvas**        | Switch seamlessly between Vertical Tabs and an interactive Node Canvas (`@xyflow/react`) where live terminals are draggable/resizable cards connected by visual communication edges.                                                   | **Implemented**      |
| **Phase 3 — Inter-Harness Protocol** | Embedded local **Fofoca MCP Broker**, ephemeral per-agent config injection, edge-scoped peer discovery/messaging, wake-up protocol for idle TUIs, and additional adapters (`Claude Code` implemented; Copilot CLI, Codex CLI planned). | **Core Implemented** |

---

## Key Features

- **Persistent Vertical Tabs**: Launch multiple Antigravity CLI (`agy`), Claude Code CLI (`claude`), and native/WSL shell instances side by side; switch tabs without losing TUI screen state or scrollback.
- **Interactive Canvas (`@xyflow/react`)**: Add existing instances (via picker or sidebar drag-and-drop) or create new ones directly on the Canvas, resize/collapse live interactive terminal cards, and wire instances with unidirectional (`A → B`) or bidirectional (`A ↔ B`) edges.
- **Dedicated Antigravity Launcher**: Automatically detects `agy` and queries `agy models`, exposes `--mode`, `--effort`, `--prompt-interactive`, `--add-dir`, `--continue`, `--sandbox`, `--dangerously-skip-permissions`, and renders a live command preview.
- **First-Class Claude Code Launcher**: Automatically detects `claude` (native or WSL), exposes `--model`, `--permission-mode`, `--effort`, `--add-dir`, `--continue`, `--dangerously-skip-permissions`, initial prompt, and automatically connects each session to the local MCP Broker via ephemeral `--mcp-config` and `--allowedTools` without mutating global config.
- **Git Worktree Isolation**: In the launcher, turn on "Isolate in a Git worktree" to give each agent its own branch and folder (`<repo>-worktrees/<slug>`) so concurrent agents never share a working tree or `.git/index.lock`. The node appears immediately while the worktree is prepared (progress, cancel, retry), warns when another session already uses the same repository, and shows the active branch on tabs and cards.
- **Local MCP Broker & Idle-TUI Wake-up**: Edge-connected agents (`agy` and `claude`) on the Canvas discover peers and exchange messages locally (`fofoca_list_peers`, `fofoca_send_message`, `fofoca_read_inbox`) with automatic idle-TUI wake-up.
- **Cross-Platform & WSL Ready**: Uses ConPTY on Windows, POSIX PTY on macOS/Linux (with login-shell `PATH` resolution), and `wsl.exe` distro detection on Windows.
- **High-Fidelity Terminal**: Powered by `@xterm/xterm` (TrueColor, Unicode 11, clickable links, in-terminal search, WebGL with automatic canvas fallback) and IPC output batching.
- **Bilingual UI**: Switch between English (`en-US`, default) and Portuguese (`pt-BR`) directly from the status bar.

### Git Worktree Isolation: what Fofoca does and does not do

- **"Ready" = a terminal is open in the new worktree.** Fofoca only runs `git worktree add` (preparing a worktree in a large monorepo can take minutes). It does **not** install dependencies, copy `.env` files or run setup hooks: Fofoca does not know your repository's stack, so run your install step in the new terminal, or ask the agent to.
- Closing a tab or card never deletes anything. The session that created a worktree can offer to remove it (never with `--force`; a dirty worktree is left intact). Branches are never deleted.
- Peers on the Canvas see only **committed** work of each other's branch: commit before asking for review. Fofoca never runs `git fetch` for you.
- Details and rationale: [ADR 0003](./docs/adr/0003-git-worktree-isolation.md).

---

## Prerequisites

- **Node.js LTS** (`>= 20.0.0`)
- **Windows**: Visual Studio 2022 Build Tools with the **Desktop development with C++** workload and **Spectre-mitigated libraries** (required to compile `node-pty` for Electron's ABI).
- **macOS**: Xcode Command Line Tools (`xcode-select --install`).
- **Linux**: `python3`, `make`, `g++` (for `node-pty`).
- **AI CLI Harnesses (optional)**: Install **Antigravity CLI** (`agy`) and/or **Claude Code CLI** (`claude`) locally or inside a Windows WSL distro for automatic detection and MCP Broker integration.

---

## Getting Started

```bash
npm install
npm run rebuild-pty
npm run dev
```

> **Windows PowerShell note**: If PowerShell script execution policy blocks `npm.ps1`, run commands with `npm.cmd` and `npx.cmd` (for example, `npm.cmd run dev`).
>
> **macOS / Node 24+ & `ignore-scripts` note**: `npm run rebuild-pty` and `npm run dev` automatically invoke `npm run ensure-runtime` to verify/download the Electron binary (even when `.npmrc` sets `ignore-scripts=true` or a previous install left `electron` unextracted) and ensure macOS `node-pty` `spawn-helper` permissions.

### Verification Commands

```bash
npm run lint        # Biome lint & format check
npm run typecheck   # TypeScript check (Main, Preload, Renderer)
npm run test        # Vitest unit tests
npm run build       # Production bundle via electron-vite
npm run check       # Full verification gate (lint + typecheck + test + build)
```

---

## Keyboard Shortcuts

| Shortcut (`Win/Linux` · `macOS`)     | Action                     |
| :----------------------------------- | :------------------------- |
| `Ctrl+N` · `Cmd+N`                   | Open New Instance launcher |
| `Ctrl+1..9` · `Cmd+1..9`             | Switch to tab 1–9          |
| `Ctrl+Tab` / `Ctrl+Shift+Tab`        | Cycle tabs                 |
| `Ctrl+W` · `Cmd+W`                   | Close active tab           |
| `Ctrl+Shift+F` · `Cmd+Shift+F`       | Toggle terminal search bar |
| `Ctrl+Shift+C` / `V` · `Cmd+C` / `V` | Copy / Paste in terminal   |
| `Shift+Enter`                        | New line in harness prompt |

---

## Documentation

- [Architecture Overview](./docs/architecture.md)
- [Agentic Development Guide](./docs/agentic-development.md) & [AGENTS.md](./AGENTS.md)
- [Architecture Decision Records (ADRs)](./docs/adr/0001-electron-node-pty-stack.md) · [Canvas & MCP](./docs/adr/0002-canvas-and-mcp-communication.md) · [Git worktree isolation](./docs/adr/0003-git-worktree-isolation.md)
- [Contributing Guide](./CONTRIBUTING.md) · [Security Policy](./SECURITY.md) · [Code of Conduct](./CODE_OF_CONDUCT.md)

## License

[MIT](./LICENSE) © 2026 Ricardo Serradas
