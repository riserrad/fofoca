# Product Context — Fofoca

> Internal product context for maintainers and AI agents (English-only, like `AGENTS.md`). For technical invariants and architecture, see `AGENTS.md`, `docs/architecture.md`, and `docs/adr/`.

## 1. Vision & Value Proposition

- **One-liner:** A cross-platform, local-first multi-terminal orchestrator (Vertical Tabs + Interactive Infinite Canvas) built to run, monitor, and visually wire multiple AI CLI harnesses (Antigravity CLI, Claude Code, Codex CLI, GitHub Copilot CLI, and native/WSL shells) so they can work and communicate side by side.
- **Primary Target User:** Software engineers running parallel agentic workflows (across multiple git worktrees, repositories, or concurrent CLI sessions) who struggle with context switching, visual clutter, and manual copy-pasting between agents in traditional tabbed terminals.
- **Core Problem:** Managing state, spatial visibility, and inter-agent coordination across concurrent AI CLI sessions without losing running TUI context or editing the user's own CLI settings files.
- **Core Differentiator ("Why Fofoca"):** Beyond hosting live terminals on an infinite canvas, users draw visual edges between agents (`A → B`, `A ↔ B`) so harnesses can discover and message edge-connected peers through an embedded local MCP Broker (`127.0.0.1`) with ephemeral per-session config injection (see `docs/adr/0002-canvas-and-mcp-communication.md`).

## 2. Anti-Goals (What Fofoca is NOT)

- **Not a full IDE:** Does not replace VS Code, Cursor, or code editors; focus remains strictly on visual orchestration of terminals and CLI harnesses.
- **Not a proprietary LLM wrapper:** Does not require custom API keys for core functionality or reimplement harness internals—it orchestrates CLIs already installed on the user's machine.
- **Not a repo bootstrapper:** Fofoca does not know the repository's stack and never runs repo-defined setup commands (dependency install, `postCreateCommand`, `.env` copying). For Git worktree isolation it only runs `git worktree add`; "ready" means a terminal is open in the worktree, and installing dependencies is up to the user or the agent (ADR 0003, decision P4).
- **Never destroys user work or branches:** Fofoca never deletes Git branches and never removes a worktree with `--force`, except one it created that never left `provisioning` (decisions P5/P13). Closing a tab or card never removes files.
- **No mandatory cloud infrastructure:** Local-first desktop application (MIT open-source). Hosted backends, user accounts, cloud sync, or invasive telemetry are out of scope. The only network request Fofoca itself makes is the opt-out, notify-only update check: one unauthenticated GitHub Releases request that carries no app version, identifiers, or usage data (GitHub sees the user's IP), disclosed in the Settings toggle and the README. Any new outbound request must meet the same bar.

## 3. Current Stage & Next Milestone (`v0.1`)

- **Current Stage:** Pre-release (`Phase 1 — MVP`, `Phase 2 — Interactive Canvas`, and `Phase 3 Core — Local MCP Broker & Claude Code Adapter` implemented; no public `v0.1` release yet).
- **Implemented Today:** Persistent Vertical Tabs + Interactive Node Canvas (`@xyflow/react`) sharing live PTYs, visual agent wiring (`A → B` / `A ↔ B`), first-class launchers for Antigravity CLI (`agy`) and Claude Code CLI (`claude`), native/WSL shells, activity status (`busy`/`idle`/`exited`), embedded local MCP Broker (`fofoca_list_peers`, `fofoca_send_message`, `fofoca_read_inbox`) with ephemeral per-session config injection and idle-TUI wake-up, Canvas soft context reset (`/clear` + MCP inbox/wake-up purge for idle, clean `agy`/`claude` sessions), confirmation prompts before closing live AI agents or connected sessions (regardless of status), detaching connected Canvas nodes, or closing the main window while live agents are running (with `Ctrl/Cmd+W` guarded in Canvas view), Git worktree isolation per session (Launcher toggle, async provisioning, branch badge, git-aware peers), actionable roles & custom categories (ephemeral per-session injection, immutable session snapshots, `RoleManagerModal`, role-aware `fofoca_list_peers`), workspace persistence, notify-only update notifications (GitHub Releases check with dismissible banner, opt-out toggle and manual check in a Settings panel), always-on local diagnostic log (`app.getPath('logs')/fofoca.log` with 3 × 2 MB rotation, secret/path scrubbing, and synchronous crash capture), and bilingual UI (`en-US` + `pt-BR`).
- **Mandatory `v0.1` Launch Goals:**
  1. **Cross-platform stability & distribution:** Reliable packaged installers and polished PTY + Tabs/Canvas stability across Windows (ConPTY + WSL), macOS, and Linux. Update notifications are delivered so the first public build can announce later ones; the Windows installer, signed/notarized macOS (`arm64`) DMG, and release pipeline are implemented, and Linux packages are still pending.
  2. **Multi-harness breadth (partially delivered):** First-class Claude Code CLI (`claude`) adapter delivered alongside `agy`; optionally add 1 more CLI harness adapter (e.g., Codex CLI or GitHub Copilot CLI).
  3. **Phase 3 MVP (Local Inter-Harness MCP Broker — delivered):** Embedded local MCP Broker with ephemeral per-session config injection, edge-scoped peer discovery/messaging (`fofoca_list_peers`, `fofoca_send_message`, `fofoca_read_inbox`), and idle-TUI wake-up.
- **Approved `v0.1` scope — Git worktree isolation (implemented):** Launcher toggle with async provisioning, same-repository collision warning, opt-in owner-only teardown, branch badge, and git-aware `fofoca_list_peers` (ADR 0003). Bespoke git status/diff/commit/merge UIs remain out of scope.
- **Approved `v0.1` scope — Actionable roles (implemented):** Built-in presets and custom categories/roles persisted in `userData/fofoca-roles.json`, Launcher selector/manager (`RoleManagerModal`) with exact instruction preview, immutable `roleSnapshot` per session, ephemeral per-harness injection (`--append-system-prompt-file` for `claude`, `--add-dir <session>/fofoca-role` for `agy`) independent of the MCP broker, and descriptive `roleCategory`/`roleGuidelines`/`roleGuardrails` in `fofoca_list_peers` (ADR 0004).
- **Deferred Past `v0.1` (unless directly unblocking a `v0.1` goal):** Workspace/session template marketplaces, plugin ecosystems, custom theme builders, bespoke git/diff UIs, or remote/multi-machine orchestration.

## 4. Architecture & Maintenance Constraints

- **Core Stack:** Electron + React 19 + TypeScript + `@xterm/xterm` + `node-pty` + `@xyflow/react` + Zustand, packaged with `electron-builder` (see `AGENTS.md` for full technical map).
- **Solo Maintainer Budget:** Open-source project maintained by a single primary developer. Every native PTY edge case, IPC surface, or OS-specific workaround multiplies build and debugging overhead across Windows, macOS, and Linux.
- **Product-Impacting Invariants:**
  - **Terminal state preservation:** Switching between Vertical Tabs and Canvas (or between tabs) must never reset running TUIs or scrollback.
  - **Bilingual parity (`en-US` + `pt-BR`):** Every user-facing UI feature and public doc must ship in both languages, adding real scope cost to UI-heavy features.
  - **Strict Electron security & non-invasive harness config:** Keep `contextIsolation: true`, `nodeIntegration: false`, typed preload IPC only, and never edit the user's own CLI settings files (Claude Code uses an ephemeral per-session `--mcp-config`; Antigravity uses a Fofoca-managed plugin under `~/.gemini/config/plugins/fofoca/` paired with per-session `--settings`).

## 5. Idea Triage & Cut Criteria (`-> v0.1`)

Any proposed feature idea must be **cut or deferred** if it:

1. **Does not advance a mandatory `v0.1` goal** (cross-platform stability/distribution, additional harness breadth, or hardening the Phase 3 local MCP Broker).
2. **Breaks cross-platform parity** or requires heavy OS-specific workarounds without delivering core value.
3. **Duplicates capabilities the underlying CLIs or editors already handle well** (e.g., building a bespoke diff editor or custom chat UI instead of delegating to the terminal/harness).
4. **Increases zero-config friction:** Users should be able to launch Fofoca and spin up installed CLI harnesses in under 1 minute without manual config hacks. _Clarification:_ the 1-minute limit measures **configuration** friction, not repository provisioning time (`git worktree add` can take minutes in monorepos and is not counted).
5. **Introduces remote/cloud sync or multi-machine distributed state** (_clarification:_ local single-machine inter-agent coordination via the embedded MCP Broker is explicitly **in scope** for Phase 3; remote sync and hosted backends are out of scope).
6. **Creates disproportionate maintenance burden** across native PTYs, Electron IPC, or `en-US`/`pt-BR` parity relative to user impact.

## 6. Success Signals for `v0.1`

- **Time-to-value:** A new user launches Fofoca and gets 2+ concurrent CLI agents ready in a few clicks, with no manual config hacks. Repository provisioning time (`git worktree add`, which can take minutes in monorepos) is explicitly not counted (decision P2).
- **Zero state loss:** Switching Vertical Tabs ↔ Canvas or dragging/resizing live cards never resets TUI state.
- **Working local "fofoca":** Two edge-connected agents on the Canvas exchange messages locally via the Fofoca MCP Broker without editing the user's own harness settings files.
- **Clean release readiness:** Verification gate (`npm run check`) and packaged builds succeed across Windows, macOS, and Linux.
