**English** | [Português (Brasil)](../pt-BR/adr/0002-canvas-and-mcp-communication.md)

# ADR 0002: Canvas Topology & Inter-Harness MCP Communication Architecture

- **Status**: Implemented (`v0.1` · Phase 3 Core)
- **Date**: 2026-12-13

## Context

In Phase 2, users switch between Vertical Tabs and an interactive Canvas where agents are connected with visual edges (`AgentEdge`). In Phase 3, AI CLI harnesses running inside those terminals collaborate through a shared local MCP Broker.

## Architectural Decisions

1. **Shared State Model (`src/shared/types.ts`)**:
   - Every `TerminalSessionConfig` stores `canvasRect` and `WorkspaceSnapshot` includes `viewMode`, `edges: AgentEdge[]`, and `mcpAutoWake`.
   - Switching between Vertical Tabs and Canvas reuses the same live PTY sessions without restarting running processes.
2. **Ephemeral Per-Instance MCP Injection (`agy`)**:
   - Empirically verified on `agy.exe`: `--settings` does not accept `mcpServers`. Instead, Fofoca provisions an isolated temp directory (`os.tmpdir()/fofoca-mcp/<pid>-<runId>/<sessionId>/`) containing `.agents/mcp_config.json` (server `"fofoca"`, `eager: true`) and an ephemeral `settings.json` that merges read-only user settings (`~/.gemini/antigravity-cli/settings.json` and any `--settings` from `extraArgs`) with `permissions.allow += "mcp(fofoca/*)"` and `trustedWorkspaces += <ephemeralDir>`, injected via `--add-dir` + `--settings`.
   - User global configs (`~/.gemini`) and agent `cwd` remain untouched, and crash-safe cleanup sweeps orphaned temp directories on startup.
3. **Local Streamable HTTP Broker & Windows ↔ WSL2 Bridge**:
   - `McpBroker` (`src/main/mcp/mcp-broker.ts`) binds exclusively to `127.0.0.1:0` using `@modelcontextprotocol/sdk` (`McpServer` + `StreamableHTTPServerTransport`), per-session 256-bit Bearer tokens (`crypto.timingSafeEqual`), and `Host`/`Origin` validation against DNS rebinding.
   - For WSL2 targets, `WslBridgeProbe` probes `127.0.0.1:<port>/health` (Mirrored mode) and automatically falls back in NAT mode to `wsl-stdio-bridge.ts` running via WSL interop (`ELECTRON_RUN_AS_NODE=1` + `WSLENV`) with `0600` `bridge-config.json` (no secrets in `argv`).
4. **Canvas-Scoped Peer Visibility**:
   - MCP tools (`fofoca_list_peers`, `fofoca_send_message`, `fofoca_read_inbox`) authorize and filter peers in real time based on `edges[]`, with an in-memory 100-message ring buffer per session (64 KB payload cap).
5. **Idle-TUI Wake-up with `OSC 9;4` Guardrails**:
   - `AntigravityAdapter` sets `AGY_CLI_OSC94=on` so `PtyManager` parses `OSC 9;4` sequences (`4`/`2`/`3` -> `needsInput = true`, `0` -> `needsInput = false`) and tracks `userInputDirty` + 3500 ms cooldown.
   - `WakeupCoordinator` coalesces bursts (700 ms debounce) and injects a 1-line trigger (`[Fofoca] New message(s) from <names>. Call fofoca_read_inbox to read.`) followed 50 ms later by `\r`, with a manual Wake button and a global Auto-wake toggle in `StatusBar`.
