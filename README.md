**English** | [Português (Brasil)](./README.pt-BR.md)

# Fofoca

**Fofoca** is a cross-platform desktop multi-terminal orchestrator designed to run and coordinate multiple AI CLI harnesses (Antigravity CLI, Claude Code, Copilot CLI, and more) side by side.

> **Status**: Phase 2 (Interactive Canvas) is live — switch between persistent Vertical Tabs and an interactive Node Canvas with live terminal cards and unidirectional/bidirectional agent wiring, alongside the Antigravity CLI (`agy`) launcher, WSL support, and bilingual UI (`en-US` / `pt-BR`).

---

## Roadmap

| Phase                                | Scope                                                                                                                                                                                                            | Status          |
| :----------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------- |
| **Phase 1 — MVP**                    | Multi-terminal desktop app (Windows, macOS, Linux + WSL) with vertical tabs, live activity status (`busy`/`idle`/`exited`), Antigravity CLI launcher, and workspace persistence.                                 | **Implemented** |
| **Phase 2 — Infinite Canvas**        | Switch seamlessly between Vertical Tabs and an interactive Node Canvas (`@xyflow/react`) where live terminals are draggable/resizable cards connected by visual communication edges.                             | **Implemented** |
| **Phase 3 — Inter-Harness Protocol** | Embedded local **Fofoca MCP Broker**, ephemeral per-agent config injection, edge-scoped peer discovery/messaging, wake-up protocol for idle TUIs, and additional adapters (Claude Code, Copilot CLI, Codex CLI). | Planned         |

---

## Key Features

- **Persistent Vertical Tabs**: Launch multiple Antigravity CLI (`agy`) instances and native/WSL shells side by side; switch tabs without losing TUI screen state or scrollback.
- **Interactive Canvas (`@xyflow/react`)**: Add existing instances (via picker or sidebar drag-and-drop) or create new ones directly on the Canvas, resize/collapse live interactive terminal cards, and wire instances with unidirectional (`A → B`) or bidirectional (`A ↔ B`) edges.
- **Dedicated Antigravity Launcher**: Automatically detects `agy` and queries `agy models`, exposes `--mode`, `--effort`, `--prompt-interactive`, `--add-dir`, `--continue`, `--sandbox`, `--dangerously-skip-permissions`, and renders a live command preview.
- **Cross-Platform & WSL Ready**: Uses ConPTY on Windows, POSIX PTY on macOS/Linux (with login-shell `PATH` resolution), and `wsl.exe` distro detection on Windows.
- **High-Fidelity Terminal**: Powered by `@xterm/xterm` (TrueColor, Unicode 11, clickable links, in-terminal search, WebGL with automatic canvas fallback) and IPC output batching.
- **Bilingual UI**: Switch between English (`en-US`, default) and Portuguese (`pt-BR`) directly from the status bar.

---

## Prerequisites

- **Node.js LTS** (`>= 20.0.0`)
- **Windows**: Visual Studio 2022 Build Tools with the **Desktop development with C++** workload and **Spectre-mitigated libraries** (required to compile `node-pty` for Electron's ABI).
- **macOS**: Xcode Command Line Tools (`xcode-select --install`).
- **Linux**: `python3`, `make`, `g++` (for `node-pty`).

---

## Getting Started

```bash
npm install
npm run rebuild-pty
npm run dev
```

> **Windows PowerShell note**: If PowerShell script execution policy blocks `npm.ps1`, run commands with `npm.cmd` and `npx.cmd` (for example, `npm.cmd run dev`).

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

---

## Documentation

- [Architecture Overview](./docs/architecture.md)
- [Agentic Development Guide](./docs/agentic-development.md) & [AGENTS.md](./AGENTS.md)
- [Architecture Decision Records (ADRs)](./docs/adr/0001-electron-node-pty-stack.md)
- [Contributing Guide](./CONTRIBUTING.md) · [Security Policy](./SECURITY.md) · [Code of Conduct](./CODE_OF_CONDUCT.md)

## License

[MIT](./LICENSE) © 2026 Ricardo Serradas
