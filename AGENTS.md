# AGENTS.md — Fofoca

This file is the canonical instruction source for all AI coding agents working in **Fofoca**.

## 1. Project Overview & Roadmap

**Fofoca** is a cross-platform desktop multi-terminal orchestrator (Windows, macOS, Linux + Windows WSL) built with **Electron + `electron-vite` + React 19 + TypeScript + Tailwind CSS v4 + Zustand + `@xterm/xterm` + `node-pty`**.

- **Phase 1 (Implemented)**: Multi-terminal desktop app with persistent vertical tabs, Antigravity CLI (`agy`) launcher, native/WSL shells, activity status (`busy`/`idle`/`exited`), and bilingual UI (`en-US` default + `pt-BR`).
- **Phase 2 (Implemented)**: Interactive infinite Canvas (`@xyflow/react`) sharing live PTYs with Vertical Tabs and visual communication edges (`AgentEdge`).
- **Phase 3 (Core Implemented)**: Embedded local MCP Broker (`src/main/mcp/`), ephemeral per-agent config injection, edge-scoped messaging, idle-TUI wake-up mechanism, and first-class `ClaudeCodeAdapter` (`claude`) alongside `agy` (future adapters planned: Copilot CLI, Codex CLI).

---

## 2. Architecture Map

| Directory             | Responsibility                                                                                                                                                                                                         |
| :-------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/shared/`         | Canonical types (`types.ts`), typed IPC channel constants (`ipc-channels.ts`), and role catalog/validation (`builtin-roles.ts`, `role-profile.ts`). Keep `canvasRect`, `edges[]`, and `viewMode` intact for Phase 2/3. |
| `src/main/index.ts`   | Electron `BrowserWindow` lifecycle and global `before-quit` / `window-all-closed` PTY teardown.                                                                                                                        |
| `src/main/ipc/`       | `ipcMain` handlers (`register-ipc.ts`).                                                                                                                                                                                |
| `src/main/logging/`   | Local diagnostic log (`DiagnosticLogger`, 3 x 2 MB rotation), `SecretScrubber` and crash capture. Log flat, named fields only; never PTY data, MCP content, prompts, args, env values or git stderr.                   |
| `src/main/system/`    | `SystemProbe` (`agy` and `claude` detection, `agy models`, shell detection, macOS/Linux login-shell `PATH`, UTF-16LE `wsl.exe` parsing).                                                                               |
| `src/main/harnesses/` | Extensible `HarnessAdapter` implementations (`antigravity-adapter.ts`, `claude-code-adapter.ts`, `shell-adapter.ts`, `registry.ts`) and ephemeral role launch (`role-launch.ts`).                                      |
| `src/main/git/`       | Target-native `GitService` (named read-only probes), `WorktreeProvisioner` (async `git worktree add`, cancel, boot recovery, opt-in remove), worktree journal and path helpers.                                        |
| `src/main/mcp/`       | Embedded local `McpBroker` (`127.0.0.1`), `EphemeralConfigManager`, `InboxStore`, `topology-graph.ts`, `GitMetadataCache`, `WakeupCoordinator`, and `wsl-stdio-bridge.ts`.                                             |
| `src/main/pty/`       | `PtyManager` wrapping `node-pty` (16 ms IPC output batching, 64 KB ring buffer, `busy`/`idle` tracker, process-tree kill).                                                                                             |
| `src/main/storage/`   | Atomic JSON persistence (`userData/fofoca-workspace.json`, `userData/fofoca-settings.json`, and custom roles via `roles-storage.ts` at `userData/fofoca-roles.json`).                                                  |
| `src/main/update/`    | Notify-only update check: `update-checker.ts` (single GitHub Releases request, stable-semver validation) and `UpdateService` (24 h auto-check, rate-limit bookkeeping, dismiss).                                       |
| `src/preload/`        | `contextBridge` exposing `window.fofoca`.                                                                                                                                                                              |
| `src/renderer/src/`   | React UI (`store/useWorkspaceStore.ts`, `i18n/`, `components/Sidebar/`, `Terminal/`, `Launcher/`, `StatusBar/`, `Settings/`, `UpdateBanner/`).                                                                         |

---

## 3. Non-Negotiable Invariants

1. **Electron Security**: Keep `contextIsolation: true` and `nodeIntegration: false`. Never expose raw Node APIs or `ipcRenderer` directly to the Renderer; add typed methods in `src/preload/index.ts` and `src/shared/ipc-channels.ts`. External URLs must be validated to `http:` or `https:`.
2. **Cross-Platform PTY & WSL**:
   - Use `useConpty: true` only on `win32`.
   - On Windows, `wsl.exe --list --quiet` outputs UTF-16LE and may not be installed — parse via `src/main/system/wsl-parser.ts` and fail gracefully.
   - Always quote arguments safely with `shellQuotePosix()` when building WSL commands.
   - Ensure child process trees are terminated cleanly on tab close and app exit (`killAll()`).
3. **Terminal State Preservation**: All `<TerminalPane />` instances stay mounted in the stage (`visible`/`invisible` CSS toggle) so switching tabs never resets running TUIs. Keep `WebglAddon` wrapped in `try/catch` with `onContextLoss` fallback.
4. **Bilingual Policy (`en-US` default + `pt-BR`)**:
   - Reply to the user in the language they use.
   - All UI text must go through `useT()` with matching keys in `src/renderer/src/i18n/en-US.ts` and `src/renderer/src/i18n/pt-BR.ts`.
   - Public documentation updates must keep English (`*.md`, `docs/`) and Portuguese (`*.pt-BR.md`, `docs/pt-BR/`) in sync.
5. **No Duplicate Logic**: Extract shared helpers and keep `HarnessAdapter` implementations modular.

---

## 4. Verification & Commands

Always run the full verification gate before finishing a task:

```bash
npm run check
```

(`npm run check` executes `biome check .`, `tsc --noEmit` for node and web, `vitest run`, and `electron-vite build`.)

Useful individual commands:

- `npm run dev` — launch Electron in dev mode
- `npm run format` — format code with Biome
- `npm run rebuild-pty` — recompile `node-pty` for Electron's ABI
- **Windows PowerShell note**: If `npm.ps1` is blocked by ExecutionPolicy, invoke `npm.cmd` and `npx.cmd` instead.

---

## 5. Project Skills & References

Check `.agents/skills/` when relevant:

- **Adding a new AI CLI harness**: `.agents/skills/add-harness-adapter/SKILL.md`
- **Running verification & Electron checks**: `.agents/skills/verify-fofoca/SKILL.md`
- **Syncing `en-US` and `pt-BR` docs/i18n**: `.agents/skills/bilingual-docs-sync/SKILL.md`
- **Product brainstorming**: `.agents/skills/pm-brainstorm/SKILL.md`
- **Product triage & prioritization**: `.agents/skills/pm-triage/SKILL.md`

Git worktree isolation (ADR 0003): Fofoca only runs `git worktree add`, never `--force` outside the never-left-`provisioning` exception, never deletes branches, and never runs repo-defined setup.

Actionable roles (ADR 0004): Role instructions are injected ephemerally per session, never editing repository files or the user's global CLI config, and Antigravity's `--add-dir` must always target `<session>/fofoca-role` (never the session root directory).

Product & architecture context: `PRODUCT.md`, `docs/architecture.md`, and `docs/adr/`.
