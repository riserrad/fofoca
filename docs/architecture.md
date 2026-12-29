**English** | [Português (Brasil)](./pt-BR/architecture.md)

# Fofoca Architecture

## Overview

Fofoca separates OS/PTY orchestration (Main Process), secure IPC bridging (Preload), and reactive multi-terminal UI (Renderer) while sharing a canonical TypeScript contract in `src/shared/`.

```mermaid
flowchart TB
    subgraph Renderer["Renderer Process (React + Zustand + xterm.js + React Flow)"]
        Sidebar["VerticalTabsSidebar"]
        Launcher["NewInstanceModal"]
        Stage["TerminalPane Stage (Tabs View)"]
        Canvas["CanvasView (@xyflow/react)"]
        RegistryTerm["terminal-registry.ts (single xterm.js host per session)"]
        Store["useWorkspaceStore"]
        Sidebar --> Store
        Launcher --> Store
        Store --> Stage
        Store --> Canvas
        Stage --> RegistryTerm
        Canvas --> RegistryTerm
    end

    subgraph Preload["Preload (contextIsolation: true)"]
        Api["window.fofoca"]
    end

    subgraph Main["Main Process (Electron / Node.js)"]
        Ipc["register-ipc.ts"]
        Probe["SystemProbe (agy, claude, models, shells, WSL)"]
        Registry["HarnessRegistry (Antigravity, Claude Code, Shell)"]
        Pty["PtyManager (node-pty + 16ms batching + ring buffer)"]
        Storage["WorkspaceStorage (atomic JSON)"]
        Roles["RolesStorage (fofoca-roles.json)"]
        Update["UpdateService (GitHub Releases check)"]
        Settings["SettingsStorage (fofoca-settings.json)"]
        Ipc --> Probe
        Ipc --> Registry
        Ipc --> Pty
        Ipc --> Storage
        Ipc --> Roles
        Ipc --> Update
        Registry --> Pty
        Update --> Settings
    end

    Stage <--> Api
    Launcher <--> Api
    Api <--> Ipc
```

## Key Subsystems

- **PtyManager (`src/main/pty/pty-manager.ts`)**:
  - Uses `node-pty` with `useConpty: true` on Windows and POSIX PTY on macOS/Linux.
  - Batches high-frequency stdout bursts in 16 ms / 32 KB windows before sending IPC events.
  - Maintains a 64 KB ring buffer per session so UI re-mounts can replay recent output.
  - Tracks activity (`busy` during output, transitioning to `idle` after 1500 ms of silence).
  - Terminates process trees cleanly on session close and `before-quit` (`taskkill.exe /PID <pid> /T /F` fallback on Windows).

- **HarnessRegistry (`src/main/harnesses/`)**:
  - Abstracts how each AI CLI or shell builds its `LaunchSpec` (`file`, `args`, `cwd`, `env`, `displayCommand`) across native OS targets and Windows WSL (`antigravity-adapter.ts`, `claude-code-adapter.ts`, `shell-adapter.ts`, `registry.ts`).

- **Git & Worktree Provisioning (`src/main/git/`)**:
  - `GitService` runs named, read-only probes (`rev-parse`, `for-each-ref`, `worktree list`) on the session's target (native or `wsl.exe --exec`); there is no generic "run git" channel.
  - `WorktreeProvisioner` runs `git worktree add` asynchronously (no fixed timeout; explicit cancel), streams git's stderr as `worktree:progress` events, and spawns the PTY only once the worktree is ready (`provisioning → ready → PTY`, or `provisioning → failed`).
  - Default location: `<main-toplevel>/../<repo>-worktrees/<slug>`, derived from `--git-common-dir`, with per-`(target, repoId)` root overrides.
  - Every in-flight add is recorded in `userData/fofoca-worktree-journal.json` before git starts. Cancel, failure and next-boot recovery clean up with `git worktree remove --force --force` + `git worktree prune` **only** when Fofoca created the worktree, it never left `provisioning`, and git still holds the `initializing` lock. Branches are never deleted.
  - On `before-quit`, running git trees are killed; the next boot marks those sessions `failed` (retry provisions again, reusing the branch) and cleans up in the background.
  - Launcher (`NewInstanceModal` + `components/Launcher/`): the "Isolate in a Git worktree" toggle appears only after a debounced, superseding probe confirms a repository. The branch/folder name is suggested from the session's role or name and auto-suffixed (`reviewer-2`) when the branch exists, the folder exists, or another session already owns it; the base ref defaults to `origin/HEAD` (else `HEAD`, labeled "local"; no automatic fetch). A non-blocking warning flags live sessions sharing the same `(target, toplevel)`, falling back to normalized folder comparison (low confidence) when git times out. With the toggle on, Claude Code's own `-w`/`--worktree` in the extra arguments blocks creation.
  - "Ready" means a terminal is open in the worktree. Fofoca runs only `git worktree add`: installing dependencies is up to the user or the agent (it does not know the repository's stack and never runs repo-defined setup).
  - Teardown is opt-in: closing a tab or card never removes a worktree. Only the creating session offers "Close and remove worktree", after the PTY process tree exits, without `--force` (git refuses a dirty tree and nothing is touched), and blocked while another live session shares the same `toplevel`. Branches are never deleted.
  - A `GitBranchBadge` on Sidebar tabs, Canvas cards and the session header shows the branch from `GitMetadataCache` (no probe in the renderer) and marks worktrees created by Fofoca.
  - Decisions `P1–P13`: see `docs/adr/0003-git-worktree-isolation.md`.

- **Terminal Stage & Registry (`src/renderer/src/components/Terminal/terminal-registry.ts`, `TerminalPane.tsx`)**:
  - Maintains a single `@xterm/xterm` instance per `sessionId` and reparents its DOM host seamlessly between `TerminalPane` (Tabs mode) and `TerminalNode` (Canvas mode) without unmounting or losing TUI state and scrollback.
  - Uses `@xterm/addon-webgl` with automatic fallback to the standard canvas renderer if WebGL initialization fails or loses context.

- **Interactive Canvas (`src/renderer/src/components/Canvas/CanvasView.tsx`)**:
  - Built on `@xyflow/react` with opt-in session cards (draggable, resizable, collapsible), live interactive terminals, minimap/zoom controls, and unidirectional/bidirectional `AgentEdge` wires persisted in `WorkspaceStorage`.

- **Local MCP Broker & Idle-TUI Wake-up (`src/main/mcp/`)**:
  - `McpBroker` hosts a Streamable HTTP MCP server on `127.0.0.1:0` with per-session 256-bit Bearer tokens, `Origin`/`Host` validation, and 3 Canvas-scoped tools (`fofoca_list_peers`, `fofoca_send_message`, `fofoca_read_inbox`) backed by `InboxStore` and `topology-graph.ts`. `GitMetadataCache` keeps a per-session git snapshot (`repoId`, `gitBranch`, `isWorktree`, `resolvedAt`) refreshed at session start and on every `busy → idle` transition; `fofoca_list_peers` only reads it (no git process on the request path), reports `roleCategory`, `roleGuidelines`, and `roleGuardrails` (omitted when absent) for the caller and edge-connected peers as descriptive metadata (not instructions to the reader), and the server instructions state the commit-before-review contract.
  - `EphemeralConfigManager` provisions:
    - **Antigravity (`agy`)**: a managed global `agy` plugin (`~/.gemini/config/plugins/fofoca/`, native and WSL2) with `tools.<tool>.eager: true` and per-session `bridge-config.json` + `--settings` (read-only merge) passed via `FOFOCA_MCP_BRIDGE_CONFIG` (`wsl-stdio-bridge.js` with `ELECTRON_RUN_AS_NODE=1` and inert mode outside Fofoca). The plugin is written on every launch, because any Fofoca instance that used it removes it on exit.
    - **Claude Code (`claude`)**: a per-session ephemeral `claude-mcp-config.json` (Streamable HTTP on native and WSL mirrored networking, or `wsl-stdio-bridge.js` stdio bridge on WSL NAT) injected by `ClaudeCodeAdapter` (`claude-code-adapter.ts`) via `--mcp-config <path>` and `--allowedTools mcp__fofoca__*` without mutating global Claude config.
  - `WakeupCoordinator` pairs `AGY_CLI_OSC94=on` (`OSC 9;4` parsing) and `PtyManager` user-input tracking (`userInputDirty`, 3500 ms cooldown, 700 ms debounce) with a manual Wake button and `StatusBar` Auto-wake toggle.
  - **Canvas "Reset context"** (`src/shared/context-reset.ts`, `src/main/mcp/context-reset.ts`): one toolbar button soft-resets every idle, clean `agy`/`claude` session in place (same PTY, no restart). It is disabled while any agent is `busy`/`provisioning`; `shell` sessions are ignored. On Confirm, Main re-runs the shared eligibility rules against live state and aborts if an agent became busy or a wake-up injection is in flight. For each remaining session it cancels the pending wake-up, purges the `InboxStore`, then writes the adapter's `contextResetInput` (`/clear`, then `\r` after 150 ms) via `writeSystem`, which never marks `userInputDirty`. The `\r` is dropped if the user typed or the PTY exited in between.

- **Actionable Roles & Ephemeral Injection (`src/main/storage/roles-storage.ts`, `src/main/harnesses/role-launch.ts`, `src/shared/role-profile.ts`, `src/shared/builtin-roles.ts`)**:
  - Built-in categories and presets (`builtin:*`) live in `builtin-roles.ts`; custom categories and roles (`custom:*`) are persisted atomically by `RolesStorage` in `userData/fofoca-roles.json` (versioned schema, creating a `.bak` backup before repairing lossy data and refusing writes on unsupported future versions).
  - Launcher (`RoleSection` and `RoleManagerModal` inside `NewInstanceModal`) lets users pick a built-in or custom role, manage custom categories/roles, and preview the exact instructions before launch.
  - IPC (`roles:list`, `roles:save-role`, `roles:delete-role`, `roles:save-category`, `roles:delete-category`) exposes CRUD to the renderer with strict validation.
  - Each session stores an immutable `roleSnapshot` captured at launch. `withRoleContext` provisions the role independently of the MCP broker (even if the broker is down):
    - **Claude Code (`claude`)**: writes `role-instructions.md` (`0600`) in the ephemeral session directory and passes `--append-system-prompt-file <path>` (unless the user's extra arguments already pass `--append-system-prompt-file`).
    - **Antigravity (`agy`)**: writes `.agents/rules/role.md` (`trigger: always_on`) inside `<ephemeralDir>/fofoca-role/` and passes `--add-dir <ephemeralDir>/fofoca-role` (never the session root directory, which holds the MCP broker token).
  - Decisions and known limitations: see `docs/adr/0004-actionable-roles.md`.

- **Update Notification & Settings (`src/main/update/`, `src/main/storage/settings-storage.ts`)**:
  - Notify-only: nothing is downloaded or installed. This is the only network request Fofoca itself makes (the MCP Broker binds `127.0.0.1`).
  - `update-checker.ts` (Electron-free) sends one unauthenticated `GET https://api.github.com/repos/riserrad/fofoca/releases/latest` (repository hardcoded; headers `Accept`, `X-GitHub-Api-Version`, `User-Agent: Fofoca-update-check`; no app version or identifiers) with a 5 s `AbortController` timeout, and maps the outcome to the `UpdateCheckResult` union (`up-to-date | update-available | offline | rate-limited | error`) in `src/shared/types.ts`.
  - Trust boundary: drafts and prereleases are ignored, `tag_name` must match a strict stable-semver regex, comparison with `app.getVersion()` uses `semver`, and the API's `html_url` is never used: the Release URL is built locally. `update:open-release` accepts only this repository's `/releases/tag/` URLs and opens them through `openExternalHttpUrl`.
  - `UpdateService` runs the automatic check after the main window is shown, only when `updateChecksEnabled` is on and at least 24 h have passed since `lastCheckedAt` (recorded on every outcome); on 403/429 it stores `X-RateLimit-Reset` as `rateLimitResetAt` and skips until then. Automatic failures are silent. The manual check (Settings) always runs, reports every outcome, and always reports an available update; concurrent checks share one in-flight request.
  - An available update not newer than `dismissedVersion` is not pushed. Otherwise `update:available` is pushed to the renderer, where `UpdateBanner` shows it; dismissing persists `dismissedVersion`, so the banner returns only for a newer version.
  - `SettingsStorage` persists `userData/fofoca-settings.json` (atomic write, separate from `fofoca-workspace.json`; defaults applied per key on read) with `updateChecksEnabled` (default `true`), `lastCheckedAt`, `rateLimitResetAt` and `dismissedVersion`.
  - IPC: `settings:get`, `settings:set` (only `updateChecksEnabled` and `dismissedVersion` are accepted from the renderer), `update:check`, `update:dismiss`, `update:open-release`, `update:get-state`, and the `update:available` event. The `SettingsDialog` opens from the `StatusBar` gear; its toggle help text discloses the request.
- **Diagnostic Log (`src/main/logging/`)**:
  - Always on, zero configuration: `app.getPath('logs')/fofoca.log`, 3 files of 2 MB, every write synchronous, and a write failure is swallowed. Main process only; no UI or IPC.
  - Three protection layers: (1) a structural allowlist, since each call site passes only flat, named fields (never PTY data, MCP content, prompts, extra arguments, environment values or git stderr); (2) exact values, namely sensitive `process.env` values, issued MCP tokens, known workspace paths (`~/<workspace>`) and the home directory (`~`); (3) a few patterns (`Bearer`, URL credentials, `sk-`, `ghp_`, `github_pat_`, `AKIA`). Custom role names are logged on purpose.
  - Crash capture: `uncaughtExceptionMonitor` (observes only, so Electron's error dialog and process lifetime are unchanged), `unhandledRejection`, `render-process-gone`, and renderer `console-message` events at `error` level.
  - Known gap: on macOS and Linux, `node-pty` loads its native binary at import time, before the logger exists, so a load failure there is not logged.
- **Packaging & release (`electron-builder.yml`, `build/`, `.github/workflows/release.yml`)**:
  - Data isolation: unpackaged runs (`dev`, `preview`) use `appData/fofoca-dev`; the packaged app keeps the default `userData`. The `agy` plugin lives outside `userData` and is shared by both.
  - Single instance (packaged only): a second launch exits before boot and focuses the existing window. Unpackaged runs take no lock.
  - `node-pty` and `out/main/wsl-stdio-bridge.js` are unpacked from the asar.
  - Windows uninstaller (`build/installer.nsh`): a real uninstall removes the native `agy` plugin folder; an upgrade (`--updated`) keeps it. `userData`, git worktrees and branches are never removed. WSL copies are removed by the app on a clean exit.
  - macOS DMG (`build/entitlements.mac.plist`, `build/icon-mac.svg`, `scripts/verify-mac-app.sh`): targets `arm64` with hardened runtime (`com.apple.security.cs.allow-jit`), excluding `node-pty`'s `prebuilds/`, `bin/`, and `third_party/` so only the Electron-rebuilt `build/Release/` binaries are packaged and signed. `verify-mac-app.sh` mounts the DMG and verifies the `/Applications` link, `codesign`, stapled notarization ticket, Gatekeeper (`spctl`), `arm64`-only Mach-O binaries, `node-pty` `minos <= 13.0`, and a packaged PTY smoke test.
  - Release: pushing a `v*` tag that matches `package.json` runs `build-windows` (unsigned NSIS `.exe`) and `build-macos` (signed and notarized `arm64` `.dmg` on `macos-26`), attaching both installers to a draft GitHub release (marked `--prerelease` when the tag contains `-`); publishing is manual.
