**English** | [Português (Brasil)](./README.pt-BR.md)

# Fofoca

**Fofoca** is a cross-platform desktop multi-terminal orchestrator designed to run and coordinate multiple AI CLI harnesses (Antigravity CLI, Claude Code, Copilot CLI, and more) side by side.

> **Status**: Pre-release (`v0.1` in progress) — switch seamlessly between persistent Vertical Tabs and an interactive Node Canvas with live terminal cards, unidirectional/bidirectional agent wiring, an embedded local MCP Broker with idle-TUI wake-up, first-class Antigravity (`agy`) and Claude Code (`claude`) launchers, per-session Git worktree isolation, WSL support, and bilingual UI (`en-US` / `pt-BR`).

---

## Roadmap & Feature Ideas

Fofoca tracks feature discovery and prioritization openly in [**GitHub Discussions**](https://github.com/riserrad/fofoca/discussions) rather than maintaining a static checklist in the repository.

- **Current Focus (`v0.1` Release)**: Cross-platform packaged installers and update notifications (Windows, macOS, Linux), PTY/Canvas & local MCP Broker observability and hardening, and additional CLI harness adapters (such as Codex CLI).
- **Exploring Next (`Post-v0.1`)**: `Shell ↔ Agent` Canvas workflows, bulk context/lifecycle controls, multi-project workspace topologies, and broader harness coverage (such as GitHub Copilot CLI).
- **Local-First Guardrails**: Fofoca orchestrates CLI tools already installed on your machine — it is not a code editor/IDE replacement, a proprietary LLM wrapper, or a cloud-backed service.

Follow or join the product roadmap:

- [**Pinned Product Roadmap & Triage Radar**](https://github.com/riserrad/fofoca/discussions/95) — curated milestone snapshot updated after each PM triage cycle.
- [**Approved for Current Milestone (`triage:approved`)**](https://github.com/riserrad/fofoca/discussions/categories/ideas?discussions_q=category%3AIdeas+label%3Atriage%3Aapproved+is%3Aopen) · [**Future Backlog (`triage:deferred`)**](https://github.com/riserrad/fofoca/discussions/categories/ideas?discussions_q=category%3AIdeas+label%3Atriage%3Adeferred+is%3Aopen)
- [**Propose or Vote on Feature Ideas**](https://github.com/riserrad/fofoca/discussions/categories/ideas)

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
- **Update Notifications**: On launch, at most once every 24 hours, Fofoca checks GitHub for a newer stable release and shows a dismissible banner linking to its Release page. It is notify-only: nothing is downloaded or installed; you install the new version yourself. Turn it off in **Settings** (gear in the status bar), where a manual **Check for updates** button is always available.

### Git Worktree Isolation: what Fofoca does and does not do

- **"Ready" = a terminal is open in the new worktree.** Fofoca only runs `git worktree add` (preparing a worktree in a large monorepo can take minutes). It does **not** install dependencies, copy `.env` files or run setup hooks: Fofoca does not know your repository's stack, so run your install step in the new terminal, or ask the agent to.
- Closing a tab or card never deletes anything. The session that created a worktree can offer to remove it (never with `--force`; a dirty worktree is left intact). Branches are never deleted.
- Peers on the Canvas see only **committed** work of each other's branch: commit before asking for review. Fofoca never runs `git fetch` for you.
- Details and rationale: [ADR 0003](./docs/adr/0003-git-worktree-isolation.md).

### Update check: what is sent

- **This is the only network request Fofoca itself makes.** The MCP Broker listens only on `127.0.0.1`; the CLIs you launch (`agy`, `claude`, ...) make their own requests.
- **The request**: one unauthenticated `GET https://api.github.com/repos/riserrad/fofoca/releases/latest` with the headers `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28` and `User-Agent: Fofoca-update-check`, and a 5-second timeout.
- **What is not sent**: your app version, any identifier, account, or usage data. The version comparison happens on your machine. GitHub sees what any HTTP request exposes: your IP address and standard request headers.
- **When**: on launch (after the window is shown), at most once every 24 hours, and whenever you click **Check for updates** in Settings. Automatic checks fail silently (offline, rate-limited, errors); manual checks report the result.
- **Opt-out**: uncheck **Check for updates automatically** in Settings. The choice, the last check time and a dismissed version are stored locally in `fofoca-settings.json` in the app's user-data folder. Dismissing the banner hides it until a newer version is released.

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
